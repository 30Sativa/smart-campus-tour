using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Commands.DeliverEmail;

public sealed class RecordRevokeNoticeResultCommandHandler(IInvitationRepository repository, IRegistrationRepository registrations, TimeProvider clock)
    : IRequestHandler<RecordRevokeNoticeResultCommand, Unit>
{
    public async Task<Unit> Handle(RecordRevokeNoticeResultCommand command, CancellationToken ct)
    {
        var request = await repository.GetRevokeNoticeAsync(command.AttemptId, ct);
        if (request is null) return Unit.Value;
        _ = await registrations.LockTourAsync(request.TourId!.Value, ct);
        if (!await repository.HasRevokeNoticeResultAsync(command.AttemptId, ct))
            repository.AddAudit(ClaimRevokeNoticeCommandHandler.ResultAudit(request.TourId.Value, request, command.Status, command.Code, clock.GetUtcNow()));
        return Unit.Value;
    }
}
