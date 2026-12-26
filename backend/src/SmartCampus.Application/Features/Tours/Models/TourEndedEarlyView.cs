namespace SmartCampus.Application.Features.Tours.Models;

public sealed record TourEndedEarlyView(Guid ActorUserId, string ActorName, Guid? OperatorUserId, string? OperatorName,
    DateTimeOffset? OperatorLastSeenAt);
