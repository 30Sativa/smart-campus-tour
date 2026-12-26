namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>
/// One POI over every ended Tour of the period; averages and <see cref="QuestionsPerVisit"/> are null when nothing was visited/measured.
/// </summary>
public sealed record PoiEngagementView(Guid PoiId, string Name, int Tours, int Visits, int Skips, int Questions,
    double? QuestionsPerVisit, int? AverageDwellSeconds, int? AveragePlannedDwellSeconds, int VotesReceived, int ViewersLeft,
    IReadOnlyList<string> Signals, int NotReached = 0, double? SkipRate = null, int? AverageDwellDifferenceSeconds = null,
    int VoteEligibleTours = 0, int JoinedInVisitedTours = 0, double? DropOffRate = null, Guid? LatestRouteId = null,
    int RouteCount = 0);
