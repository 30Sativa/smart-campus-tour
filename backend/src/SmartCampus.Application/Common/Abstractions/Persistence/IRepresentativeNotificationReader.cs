using SmartCampus.Application.Features.Representative.Queries.Notifications;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>Newest audit rows of the given actions on one Representative's own invitations and email-change requests.</summary>
public interface IRepresentativeNotificationReader
{
    Task<IReadOnlyList<RepresentativeNotification>> ListLatestAsync(Guid owner, IReadOnlyList<string> actions, int size, CancellationToken ct);
}
