using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Tours.Cancellation;

namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>
/// <see cref="LatestStartAt"/> is the last moment Start is accepted (published time + StartLateLimit);
/// <see cref="AutoCancelAt"/> is when the system cancels the Tour if it has not started (<see cref="TourAutoCancel.HoldEndsAt"/>).
/// Both are set by the query handlers while the Tour is SCHEDULED or READY and are null otherwise, so no screen recomputes them.
/// </summary>
public sealed record TourSummary(Guid Id, string Name, string? Description, Guid RouteId, string RouteName,
    Guid ActiveRouteId, DateTimeOffset ScheduledStartAt, string State, Guid CreatedByUserId,
    DateTimeOffset CreatedAt, DateTimeOffset? UpdatedAt, string RowVersion,
    int RegistrationCount, int InvitationCount, Guid? RouteRevisionId, TourReservationView? Reservation = null,
    TourExecutionSummary? Execution = null, RouteTestParticipantView? Operator = null,
    IReadOnlyList<ConflictBlocker>? ReadyBlockers = null, int Capacity = 0, int HeldSeats = 0,
    DateTimeOffset? RegistrationClosesAt = null, bool IsShortNotice = false,
    DateTimeOffset? LatestStartAt = null, DateTimeOffset? AutoCancelAt = null,
    DateTimeOffset? StartedAt = null, DateTimeOffset? EndedAt = null, string? EndReason = null);
