using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>The Staff list's groupings of Tour state; a single <see cref="TourListRequest.State"/> cannot express them.</summary>
public static class TourPhases
{
    public const string Upcoming = "UPCOMING";
    public const string Running = "RUNNING";
    public const string Finished = "FINISHED";
}
