using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ReissueRequest;

public sealed record ReissueRequestInput(Guid RequestId, string ExpectedRowVersion, string Reason);
/// <summary>ADR-0086: <c>Reject</c> false is the Representative asking for a new code; true is Staff turning it down.</summary>
public sealed record ReissueRequestCommand(Guid RegistrationId, Guid InvitationId, Guid Actor, Guid? Owner, bool Reject,
    ReissueRequestInput Input) : IRegistrationMutationCommand<Unit>;
public sealed class ReissueRequestCommandValidator : AbstractValidator<ReissueRequestCommand>
{
    public ReissueRequestCommandValidator()
    {
        RuleFor(c => c.Input.RequestId).NotEmpty();
        RuleFor(c => c.Input.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        RuleFor(c => c.Input.Reason).Must((c, reason) => reason is not null &&
                (c.Reject ? InvitationReissueRequests.RejectReasons : InvitationReissueRequests.Reasons).Contains(reason))
            .WithMessage("Chọn một lý do trong danh sách.");
    }
}
public sealed class ReissueRequestCommandHandler(IRegistrationRepository registrations, IInvitationRepository repository,
    InvitationSettings settings, TimeProvider clock) : IRequestHandler<ReissueRequestCommand, Unit>
{
    public async Task<Unit> Handle(ReissueRequestCommand command, CancellationToken ct)
    {
        if (!settings.Enabled) throw new ConflictException("Hỗ trợ lời mời chưa được bật.", "INVITATIONS_DISABLED");
        var (tour, registration) = await registrations.LockRegistrationAsync(command.RegistrationId, command.Owner, ct)
            ?? throw new NotFoundException("Không tìm thấy đăng ký.");
        // Only the owning Representative asks (Staff reissue directly); only Staff decide.
        if (command.Reject ? command.Owner is not null : command.Owner is null)
            throw new ForbiddenException(command.Reject ? "Chỉ Staff được từ chối yêu cầu cấp mã mới."
                : "Staff cấp mã mới trực tiếp, không cần gửi yêu cầu.");
        var action = command.Reject ? InvitationReissueRequests.Decided : InvitationReissueRequests.Requested;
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
        var pending = InvitationReissueRequests.IsPending(await repository.LatestReissueAuditAsync(invitation.Id, ct), invitation);
        if (command.Reject)
        {
            if (!pending) throw new ConflictException("Yêu cầu cấp mã mới đã được xử lý. Tải lại để kiểm tra.", "REISSUE_REQUEST_NOT_PENDING");
            repository.AddAudit(InvitationReissueRequests.Decide(invitation, tour.Id, command.Actor, command.Input.RequestId,
                accepted: false, command.Input.Reason, now));
            return Unit.Value;
        }
        InvitationPolicy.Require(InvitationPolicy.CanReissue(tour, registration, invitation, now));
        if (pending) throw new ConflictException("Đã có yêu cầu cấp mã mới đang chờ Staff duyệt.", "REISSUE_REQUEST_PENDING");
        repository.AddAudit(InvitationReissueRequests.Request(invitation, tour.Id, command.Actor, command.Input.RequestId,
            command.Input.Reason, now));
        return Unit.Value;
    }
}
