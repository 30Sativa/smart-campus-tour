using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ResendRequest;

/// <summary><c>Reason</c> is required only for a Staff rejection.</summary>
public sealed record ResendRequestInput(Guid RequestId, string ExpectedRowVersion, string? Reason = null);
/// <summary>ADR-0089: <c>Reject</c> false is the Representative, past the limit, asking Staff to resend; true is Staff turning it down.</summary>
public sealed record ResendRequestCommand(Guid RegistrationId, Guid InvitationId, Guid Actor, Guid? Owner, bool Reject,
    ResendRequestInput Input) : IRegistrationMutationCommand<Unit>;
public sealed class ResendRequestCommandValidator : AbstractValidator<ResendRequestCommand>
{
    public ResendRequestCommandValidator()
    {
        RuleFor(c => c.Input.RequestId).NotEmpty();
        RuleFor(c => c.Input.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        When(c => c.Reject, () => RuleFor(c => c.Input.Reason)
            .Must(reason => reason is not null && InvitationResendRequests.RejectReasons.Contains(reason))
            .WithMessage("Chọn một lý do trong danh sách."));
    }
}
public sealed class ResendRequestCommandHandler(IRegistrationRepository registrations, IInvitationRepository repository,
    InvitationSettings settings, TimeProvider clock) : IRequestHandler<ResendRequestCommand, Unit>
{
    public async Task<Unit> Handle(ResendRequestCommand command, CancellationToken ct)
    {
        if (!settings.Enabled) throw new ConflictException("Hỗ trợ lời mời chưa được bật.", "INVITATIONS_DISABLED");
        var (tour, registration) = await registrations.LockRegistrationAsync(command.RegistrationId, command.Owner, ct)
            ?? throw new NotFoundException("Không tìm thấy đăng ký.");
        // Only the owning Representative asks (Staff resend directly); only Staff decide.
        if (command.Reject ? command.Owner is not null : command.Owner is null)
            throw new ForbiddenException(command.Reject ? "Chỉ Staff được từ chối yêu cầu gửi lại."
                : "Staff gửi lại trực tiếp, không cần gửi yêu cầu.");
        var action = command.Reject ? InvitationResendRequests.Decided : InvitationResendRequests.Requested;
        var entity = command.InvitationId.ToString("D");
        var previous = await repository.FindRequestAsync(command.Input.RequestId, ct);
        if (previous is not null)
        {
            if (previous.ActorUserId != command.Actor || previous.EntityId != entity || previous.Action != action)
                throw new ConflictException("Mã yêu cầu đã được dùng cho thao tác khác.", "IDEMPOTENCY_CONFLICT");
            return Unit.Value;
        }
        var invitation = (await repository.LoadAsync(registration.Id, ct)).SingleOrDefault(i => i.Id == command.InvitationId)
            ?? throw new NotFoundException("Không tìm thấy lời mời.");
        RowVersionToken.EnsureCurrent(invitation.RowVersion, command.Input.ExpectedRowVersion);
        var now = clock.GetUtcNow();
        var pending = InvitationResendRequests.IsPending(await repository.LatestResendRequestAuditAsync(invitation.Id, ct), invitation);
        if (command.Reject)
        {
            if (!pending) throw new ConflictException("Yêu cầu gửi lại đã được xử lý. Tải lại để kiểm tra.", "RESEND_REQUEST_NOT_PENDING");
            repository.AddAudit(InvitationResendRequests.Decide(invitation, tour.Id, command.Actor, command.Input.RequestId,
                "REJECTED", command.Input.Reason, now));
            return Unit.Value;
        }
        InvitationPolicy.Require(InvitationPolicy.CanSend(tour, registration, invitation, now));
        if (pending) throw new ConflictException("Đã có yêu cầu gửi lại đang chờ Staff xử lý.", "RESEND_REQUEST_PENDING");
        var counted = InvitationResendRequests.Counted(
            await repository.ResendTimesAsync(invitation.Id, command.Actor, now - InvitationResendRequests.Window, ct), now);
        if (InvitationResendRequests.Left(counted) > 0)
            throw new ConflictException("Bạn vẫn còn lượt tự gửi lại cho lời mời này.", "RESEND_REQUEST_NOT_ALLOWED");
        repository.AddAudit(InvitationResendRequests.Request(invitation, tour.Id, command.Actor, command.Input.RequestId, now));
        return Unit.Value;
    }
}
