namespace SmartCampus.Application.Features.FleetCamera.Models;

public static class CameraDemandRules
{
    /// <summary>A running Tour always wins; otherwise a lease that has not ended yet.</summary>
    public static (bool Wanted, string Reason) Decide(bool hasRunningTour, DateTimeOffset? leaseUntil, DateTimeOffset now) =>
        hasRunningTour ? (true, CameraDemandReasons.TourRunning)
        : leaseUntil is { } until && until > now ? (true, CameraDemandReasons.StaffWatching)
        : (false, CameraDemandReasons.Idle);
}
