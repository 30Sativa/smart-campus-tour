using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Invitations.Commands.DeliverEmail;

public sealed class RecordEmailResultCommandHandler(IInvitationRepository repository, IRegistrationRepository registrations, TimeProvider clock)
    : IRequestHandler<RecordEmailResultCommand, Unit>
{
    public async Task<Unit> Handle(RecordEmailResultCommand command, CancellationToken ct)
    {
        var request = await repository.GetAttemptAsync(command.AttemptId, ct);
        if (request is null) return Unit.Value;
        _ = await registrations.LockTourAsync(request.TourId!.Value, ct);
        if (!await repository.HasResultAsync(command.AttemptId, ct))
            repository.AddAudit(InvitationAudit.Create(request.TourId.Value, request.ActorUserId, InvitationAudit.Result,
                request.EntityId, command.AttemptId, clock.GetUtcNow(), command.Status, new { code = command.Code }));
        return Unit.Value;
    }
}
