namespace SmartCampus.Application.Features.TourEngagement.Models;

public sealed record EngagementTourRowView(Guid TourId, string Name, string State, DateTimeOffset? StartedAt, string? RouteName,
    int AcceptedRows, int JoinedRows, int Questions, int ViewersLeft, string OutcomeKind = "", int? ActualDurationSeconds = null,
    int VisitedStops = 0, int TotalStops = 0, int VotedRows = 0, bool ViewerChoosesNextStop = false);
