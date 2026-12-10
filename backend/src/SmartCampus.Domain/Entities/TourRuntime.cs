namespace SmartCampus.Domain.Entities;

/// <summary>Stored Tour runtime values used by M2.2 (ADR-0043). PREPARING_VIEW and RETURNING_FRONT wait for M2.5.</summary>
public static class TourRuntime
{
    public const string Running = "RUNNING";
    public const string Completed = "COMPLETED";
    public const string Cancelled = "CANCELLED";
    public const string Normal = "NORMAL";
    public const string NeedsAssistance = "NEEDS_ASSISTANCE";
    /// <summary>The Operator paused a leg and the robot reported it ended: stopped on purpose, not an incident.</summary>
    public const string Paused = "PAUSED";
    /// <summary>Opened and waiting at the start for the Operator to depart; no command yet.</summary>
    public const string Initializing = "INITIALIZING";
    public const string Navigating = "NAVIGATING";
    public const string Observing = "OBSERVING";
    public const string ReturningToEnd = "RETURNING_TO_END";
    public const string NavigationFailed = "NavigationFailed";
    public const string CommandRejected = "CommandRejected";
    public const string CommandUnknown = "CommandUnknown";
    /// <summary>A GoTo expired undelivered while telemetry was fresh: the robot provably never received it.</summary>
    public const string CommandExpired = "CommandExpired";
    public const string RobotDisconnected = "RobotDisconnected";
    public const string BackendRestarted = "BackendRestarted";
}
