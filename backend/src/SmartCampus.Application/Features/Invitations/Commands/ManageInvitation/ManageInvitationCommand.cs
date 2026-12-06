using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Invitations.Commands.ManageInvitation;

public sealed record InvitationRequest(Guid RequestId, string ExpectedRowVersion, string? ExpectedTourRowVersion = null);
public sealed record ManageInvitationCommand(Guid RegistrationId, Guid? InvitationId, Guid Actor, Guid? Owner,
    string Operation, InvitationRequest Request) : IRegistrationMutationCommand<Unit>;
public sealed class ManageInvitationCommandValidator : AbstractValidator<ManageInvitationCommand>
{
    public ManageInvitationCommandValidator()
    {
        RuleFor(c => c.Request.RequestId).NotEmpty();
        RuleFor(c => c.Request.ExpectedRowVersion).Must(RowVersionToken.IsValid);
        When(c => c.Operation == "issue", () => RuleFor(c => c.Request.ExpectedTourRowVersion).Must(RowVersionToken.IsValid));
    }
}
public sealed class ManageInvitationCommandHandler(IRegistrationRepository registrations, IInvitationRepository repository,
    InvitationSettings settings, InvitationIssuer issuer, TimeProvider clock)
    : IRequestHandler<ManageInvitationCommand, Unit>
{
    public async Task<Unit> Handle(ManageInvitationCommand command, CancellationToken ct)
    {
        if (!settings.Enabled) throw new ConflictException("Hỗ trợ lời mời chưa được bật.", "INVITATIONS_DISABLED");
        var (tour, registration) = await registrations.LockRegistrationAsync(command.RegistrationId, command.Owner, ct)
            ?? throw new NotFoundException("Không tìm thấy đăng ký.");
        // ADR-0083: a Representative (Owner set) may issue and resend; revoking and reissuing a code is Staff only.
        if (command.Owner is not null && command.Operation is "reissue" or "revoke")
            throw new ForbiddenException("Chỉ Staff được thu hồi hoặc cấp mã mới. Liên hệ Staff nếu mã bị lộ.");
        var entity = (command.InvitationId ?? registration.Id).ToString("D");
        var action = "INVITATION_" + command.Operation.ToUpperInvariant();
        var previous = await repository.FindRequestAsync(command.Request.RequestId, ct);
        if (previous is not null)
        {
            if (previous.ActorUserId != command.Actor || previous.EntityId != entity || previous.Action != action)
                throw new ConflictException("Mã yêu cầu đã được dùng cho thao tác khác.", "IDEMPOTENCY_CONFLICT");
            return Unit.Value;
        }
        var now = clock.GetUtcNow();
        if (command.Operation == "issue")
        {
            RowVersionToken.EnsureCurrent(registration.RowVersion, command.Request.ExpectedRowVersion);
            RowVersionToken.EnsureCurrent(tour.RowVersion, command.Request.ExpectedTourRowVersion!);
            var issuedRows = (await repository.LoadAsync(registration.Id, ct)).Select(invitation => invitation.RosterRowId).ToHashSet();
            InvitationPolicy.Require(registration.RosterRows.Any(row => row.IsActive &&
                row.ParticipationState == RosterParticipationStates.Accepted && !issuedRows.Contains(row.Id)) &&
                tour.State is "SCHEDULED" or "READY" or "RUNNING");
            await issuer.IssueAsync(registration, tour, command.Actor, now, ct);
        }
        else
        {
            var invitation = (await repository.LoadAsync(registration.Id, ct)).SingleOrDefault(i => i.Id == command.InvitationId)
                ?? throw new NotFoundException("Không tìm thấy lời mời.");
            RowVersionToken.EnsureCurrent(invitation.RowVersion, command.Request.ExpectedRowVersion);
            InvitationPolicy.Require(command.Operation == "revoke"
                ? InvitationPolicy.CanRevoke(tour, registration, invitation, now)
                : command.Operation == "reissue" ? InvitationPolicy.CanReissue(tour, registration, invitation, now)
                : InvitationPolicy.CanSend(tour, registration, invitation, now));
            if (command.Operation != "revoke")
            {
                var latest = await repository.LatestSendAsync(invitation.Id, ct);
                if (latest?.OccurredAt.AddSeconds(60) > now)
                    throw new ConflictException("Vui lòng đợi một phút trước khi gửi lại.", "EMAIL_COOLDOWN");
            }
            if (command.Operation == "resend")
            {
                // ADR-0087: the Representative resends one invitation at most 3 times in 24 hours; Staff are not limited.
                if (command.Owner is not null)
                {
                    var counted = InvitationResendRequests.Counted(
                        await repository.ResendTimesAsync(invitation.Id, command.Actor, now - InvitationResendRequests.Window, ct), now);
                    if (InvitationResendRequests.Left(counted) == 0)
                        throw new ConflictException($"Bạn đã gửi lại {InvitationResendRequests.Limit} lần trong 24 giờ cho lời mời này. " +
                            "Hãy nhờ Staff gửi lại.", "RESEND_LIMIT_REACHED");
                }
                // A pending request is answered by this resend: Staff approve it, or the Representative's own resend withdraws it.
                if (InvitationResendRequests.IsPending(await repository.LatestResendRequestAuditAsync(invitation.Id, ct), invitation))
                    repository.AddAudit(InvitationResendRequests.Decide(invitation, tour.Id, command.Actor, Guid.NewGuid(),
                        command.Owner is null ? "ACCEPTED" : "WITHDRAWN", reason: null, now));
            }
            if (command.Operation is "reissue" or "revoke")
            {
                if (command.Operation == "revoke")
                {
                    InvitationIssuer.CloseSessions(invitation, now);
                    invitation.RevokedAt = now;
                    InvitationRevokeNotice.Queue(repository, settings, invitation, tour.Id, command.Actor, now);
                }
                else
                {
                    // ADR-0086: reissuing is how Staff approve a pending Representative request; record the answer in
                    // the same commit. Checked before ReissueAsync moves AccessVersion past the request.
                    if (InvitationReissueRequests.IsPending(await repository.LatestReissueAuditAsync(invitation.Id, ct), invitation))
                        repository.AddAudit(InvitationReissueRequests.Decide(invitation, tour.Id, command.Actor, Guid.NewGuid(),
                            accepted: true, reason: null, now));
                    await issuer.ReissueAsync(invitation, now, ct);
                }
            }
            if (command.Operation != "revoke") repository.AddAudit(InvitationAudit.Request(invitation, tour.Id, command.Actor, now));
        }
        repository.AddAudit(InvitationAudit.Create(tour.Id, command.Actor, action, entity, command.Request.RequestId,
            now, "OK", entityType: command.Operation == "issue" ? "GroupRegistration" : "Invitation"));
        return Unit.Value;
    }
}
