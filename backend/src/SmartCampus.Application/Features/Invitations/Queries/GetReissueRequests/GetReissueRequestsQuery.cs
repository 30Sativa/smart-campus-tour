using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Queries.GetReissueRequests;

/// <summary>ADR-0086: pending Representative requests for a new code, oldest first, for the Staff work queue.</summary>
public sealed record GetReissueRequestsQuery : IQuery<IReadOnlyList<ReissueRequestItem>>;
public sealed record ReissueRequestItem(Guid RequestId, Guid RegistrationId, Guid InvitationId, int RowNumber, string DisplayName,
    string Reason, DateTimeOffset RequestedAt, string TourName, DateTimeOffset TourStartAt, bool CanReview);
public sealed class GetReissueRequestsQueryHandler(IInvitationRepository repository, InvitationSettings settings, TimeProvider clock)
    : IRequestHandler<GetReissueRequestsQuery, IReadOnlyList<ReissueRequestItem>>
{
    public async Task<IReadOnlyList<ReissueRequestItem>> Handle(GetReissueRequestsQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        return (await repository.PendingReissueRequestsAsync(ct)).Select(p => {
            var row = p.Invitation.RosterRow; var registration = row.Registration; var tour = registration.Tour;
            // A request left pending on a Tour that has moved on can no longer be approved; it is listed but not work.
            return new ReissueRequestItem(p.Request.CorrelationId!.Value, registration.Id, p.Invitation.Id, row.RowNumber,
                row.DisplayName, InvitationReissueRequests.Reason(p.Request), p.Request.OccurredAt, tour.Name,
                tour.ScheduledStartAt, settings.Enabled && InvitationPolicy.CanReissue(tour, registration, p.Invitation, now));
        }).ToArray();
    }
}
