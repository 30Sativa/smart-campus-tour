using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Tours.Commands.DeliverCancelNotice;

public sealed class RecordTourCancelNoticeResultCommandHandler(IInvitationRepository repository, IRegistrationRepository registrations, TimeProvider clock)
    : IRequestHandler<RecordTourCancelNoticeResultCommand, Unit>
{
    public async Task<Unit> Handle(RecordTourCancelNoticeResultCommand command, CancellationToken ct)
    {
        var request = await repository.GetTourCancelNoticeAsync(command.AttemptId, ct);
        if (request is null) return Unit.Value;
        var tourId = request.TourId!.Value;
        _ = await registrations.LockTourAsync(tourId, ct);
        if (await repository.HasTourCancelNoticeResultAsync(command.AttemptId, ct)) return Unit.Value;
        var now = clock.GetUtcNow();
        if (command.SentCount > 0)
            repository.AddAudit(TourCancelNoticeAudit.Create(tourId, request.ActorUserId, TourCancelNoticeAudit.Sent, command.AttemptId, now,
                "ACCEPTED", new { recipientCount = command.SentCount }));
        foreach (var failure in command.Failures)
            repository.AddAudit(TourCancelNoticeAudit.Create(tourId, request.ActorUserId, TourCancelNoticeAudit.Failed, command.AttemptId, now,
                failure.Status, new { code = failure.Code }, "GroupRegistration", failure.RegistrationId.ToString("D")));
        return Unit.Value;
    }
}
