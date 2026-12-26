namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>Stored values of <c>RouteRobotTestRuns.Status</c> (ADR-0098).</summary>
public static class RouteRobotTestRunStatuses
{
    public const string Queued = "Queued";
    public const string Running = "Running";
    public const string Passed = "Passed";
    public const string Failed = "Failed";
    /// <summary>Stopped by a heavy failure (18/12/2026 update): see <c>RouteRobotTestRuns.AbortReason</c>.</summary>
    public const string Aborted = "Aborted";
    /// <summary>Before v1.41 a stop by Technical Staff; kept for older rows, new runs end <see cref="Aborted"/> CANCELLED.</summary>
    public const string Cancelled = "Cancelled";
    /// <summary>Before v1.41 a timed-out leg; kept for older rows, new runs end <see cref="Aborted"/> TIMEOUT.</summary>
    public const string TimedOut = "TimedOut";

    public static bool IsOpen(string status) => status is Queued or Running;
}
