using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.Invitations.Queries.GetResendRequests;

/// <summary>ADR-0087: pending Representative requests for Staff to resend an invitation, oldest first.</summary>
public sealed record GetResendRequestsQuery : IQuery<IReadOnlyList<ResendRequestItem>>;
public sealed record ResendRequestItem(Guid RequestId, Guid RegistrationId, Guid InvitationId, int RowNumber, string DisplayName,
    DateTimeOffset RequestedAt, string TourName, DateTimeOffset TourStartAt, bool CanReview);
public sealed class GetResendRequestsQueryHandler(IInvitationRepository repository, InvitationSettings settings, TimeProvider clock)
    : IRequestHandler<GetResendRequestsQuery, IReadOnlyList<ResendRequestItem>>
{
    public async Task<IReadOnlyList<ResendRequestItem>> Handle(GetResendRequestsQuery query, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        return (await repository.PendingResendRequestsAsync(ct)).Select(p => {
            var row = p.Invitation.RosterRow; var registration = row.Registration; var tour = registration.Tour;
            // A request whose invitation can no longer be sent (Tour moved on, code expired) is listed but not work.
            return new ResendRequestItem(p.Request.CorrelationId!.Value, registration.Id, p.Invitation.Id, row.RowNumber,
                row.DisplayName, p.Request.OccurredAt, tour.Name, tour.ScheduledStartAt,
                settings.Enabled && InvitationPolicy.CanSend(tour, registration, p.Invitation, now));
        }).ToArray();
    }
}
