namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>Business outcome classification derived from Tour state and timestamps (no new Tour state added).</summary>
public static class EngagementTourOutcomes
{
    public const string Completed = "COMPLETED";
    public const string EndedEarly = "ENDED_EARLY";
    public const string CancelledBeforeStart = "CANCELLED_BEFORE_START";
    public const string Running = "RUNNING";
    public const string Upcoming = "UPCOMING";
}
