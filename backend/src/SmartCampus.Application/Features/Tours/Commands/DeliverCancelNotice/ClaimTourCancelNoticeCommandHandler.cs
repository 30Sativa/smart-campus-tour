using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Tours.Commands.DeliverCancelNotice;

public sealed class ClaimTourCancelNoticeCommandHandler(IInvitationRepository repository, IRegistrationRepository registrations, TimeProvider clock)
    : IRequestHandler<ClaimTourCancelNoticeCommand, IReadOnlyList<TourCancelEmail>>
{
    public async Task<IReadOnlyList<TourCancelEmail>> Handle(ClaimTourCancelNoticeCommand command, CancellationToken ct)
    {
        var request = await repository.GetTourCancelNoticeAsync(command.AttemptId, ct);
        if (request is null) return [];
        var tour = await registrations.LockTourAsync(request.TourId!.Value, ct);
        if (tour is null || await repository.HasTourCancelNoticeResultAsync(command.AttemptId, ct)) return [];
        var started = await repository.HasTourCancelNoticeStartedAsync(command.AttemptId, ct);
        var ids = TourCancelNoticeAudit.RegistrationIds(request);
        var now = clock.GetUtcNow();
        if (command.Interrupted)
        {
            // Some of the batch may already be out, so it is reported and never sent twice.
            if (started) repository.AddAudit(TourCancelNoticeAudit.Create(tour.Id, request.ActorUserId, TourCancelNoticeAudit.Failed,
                command.AttemptId, now, "UNKNOWN", new { code = "INTERRUPTED", recipientCount = ids.Length }));
            return [];
        }
        if (started) return [];
        var kind = TourCancelNoticeAudit.Kind(request);
        if (kind is not (TourCancelNoticeKinds.Cancelled or TourCancelNoticeKinds.EndedEarly))
        {
            // Legacy requests have no durable template choice. Do not guess and risk emailing a private End Early reason.
            repository.AddAudit(TourCancelNoticeAudit.Create(tour.Id, request.ActorUserId, TourCancelNoticeAudit.Failed,
                command.AttemptId, now, "FAILED", new { code = "NOTICE_KIND_INVALID", recipientCount = ids.Length }));
            return [];
        }
        repository.AddAudit(TourCancelNoticeAudit.Create(tour.Id, request.ActorUserId, TourCancelNoticeAudit.Started, command.AttemptId, now, "PENDING"));
        var endedEarly = kind == TourCancelNoticeKinds.EndedEarly;
        var reason = endedEarly ? string.Empty : TourAutoCancel.NoticeReason(request.ActorUserId, tour.EndReason);
        // A representative with several groups under one contact address gets one email.
        return (await repository.LoadTourCancelRecipientsAsync(ids, ct))
            .DistinctBy(recipient => recipient.Email.Trim(), StringComparer.OrdinalIgnoreCase)
            .Select(recipient => new TourCancelEmail(tour.Id, command.AttemptId, recipient.RegistrationId, recipient.Email.Trim(),
                tour.Name, tour.ScheduledStartAt, reason, endedEarly)).ToArray();
    }
}
