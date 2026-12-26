namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>The Staff list's groupings of Tour state; a single <see cref="TourListRequest.State"/> cannot express them.</summary>
public static class TourPhases
{
    public const string Upcoming = "UPCOMING";
    public const string Running = "RUNNING";
    public const string Finished = "FINISHED";
}
