using SmartCampus.Application.Features.Tours.Scheduling;

namespace SmartCampus.Application.Features.FleetCommands;

/// <summary>
/// The <c>FleetCommands</c> section of ADR-0042. <see cref="Enabled"/> (off by default) only gates movement: while it is
/// false Start, Next and Retry refuse, so no GoTo row is written, and poll hands out no GoTo. Everything that makes the
/// robot safer keeps running: poll still checks the stream, applies the timeouts and delivers an open Cancel, results are
/// always recorded, and the sweeper and restart recovery always run. Turning it on does not move a physical robot by
/// itself: Technical Staff must also set <c>IsDispatchEnabled</c> on that robot, with GATE A evidence (ADR-0049).
/// </summary>
public sealed class FleetCommandSettings
{
    public FleetCommandSettings(bool enabled = false, int maxTelemetryAgeSeconds = 2, int startLateLimitMinutes = 15,
        int acceptWindowSeconds = 30, int legResultTimeoutSeconds = 600, int sweepIntervalSeconds = 5,
        int startEarlyLimitMinutes = 10, double arrivalToleranceMeters = 0.7, double arrivalToleranceDegrees = 180.0,
        int navCommandTimeoutSeconds = 90, int navStartTimeoutSeconds = 240)
    {
        // ADR-0050: an early Start must stay inside the robot hold, which opens one buffer before the Tour start.
        if (startEarlyLimitMinutes < 0 || TimeSpan.FromMinutes(startEarlyLimitMinutes) > TourSchedule.ReservationBuffer)
            throw new InvalidOperationException(
                $"FleetCommands:StartEarlyLimitMinutes must be between 0 and {TourSchedule.ReservationBuffer.TotalMinutes:0}.");
        if (maxTelemetryAgeSeconds <= 0)
            throw new InvalidOperationException("FleetCommands:MaxTelemetryAgeSeconds must be positive.");
        // A late Start must stay inside the robot hold too: a shift fits the run plus one buffer on each side, so a run
        // started more than one buffer late would end after the hold and could overlap the next Tour's.
        if (startLateLimitMinutes < 0 || TimeSpan.FromMinutes(startLateLimitMinutes) > TourSchedule.ReservationBuffer)
            throw new InvalidOperationException(
                $"FleetCommands:StartLateLimitMinutes must be between 0 and {TourSchedule.ReservationBuffer.TotalMinutes:0}.");
        if (acceptWindowSeconds <= 0)
            throw new InvalidOperationException("FleetCommands:AcceptWindowSeconds must be positive.");
        if (legResultTimeoutSeconds <= 0)
            throw new InvalidOperationException("FleetCommands:LegResultTimeoutSeconds must be positive.");
        if (sweepIntervalSeconds <= 0)
            throw new InvalidOperationException("FleetCommands:SweepIntervalSeconds must be positive.");
        if (arrivalToleranceMeters <= 0)
            throw new InvalidOperationException("FleetCommands:ArrivalToleranceMeters must be positive.");
        if (arrivalToleranceDegrees <= 0 || arrivalToleranceDegrees > 180)
            throw new InvalidOperationException("FleetCommands:ArrivalToleranceDegrees must be between 0 and 180.");
        if (navCommandTimeoutSeconds <= 0)
            throw new InvalidOperationException("FleetCommands:NavCommandTimeoutSeconds must be positive.");
        if (navStartTimeoutSeconds <= 0)
            throw new InvalidOperationException("FleetCommands:NavStartTimeout must be positive.");
        Enabled = enabled;
        MaxTelemetryAge = TimeSpan.FromSeconds(maxTelemetryAgeSeconds);
        StartLateLimit = TimeSpan.FromMinutes(startLateLimitMinutes);
        StartEarlyLimit = TimeSpan.FromMinutes(startEarlyLimitMinutes);
        AcceptWindow = TimeSpan.FromSeconds(acceptWindowSeconds);
        LegResultTimeout = TimeSpan.FromSeconds(legResultTimeoutSeconds);
        SweepInterval = TimeSpan.FromSeconds(sweepIntervalSeconds);
        ArrivalToleranceMeters = arrivalToleranceMeters;
        ArrivalToleranceDegrees = arrivalToleranceDegrees;
        NavCommandTimeout = TimeSpan.FromSeconds(navCommandTimeoutSeconds);
        NavStartTimeout = TimeSpan.FromSeconds(navStartTimeoutSeconds);
    }

    public bool Enabled { get; }
    /// <summary>Latest telemetry must have been received by the server no longer ago than this (SRS §7).</summary>
    public TimeSpan MaxTelemetryAge { get; }
    /// <summary>Start is accepted until ScheduledStartAt + this (ADR-0042 §7, D2).</summary>
    public TimeSpan StartLateLimit { get; }
    /// <summary>Start is accepted from ScheduledStartAt − this, at most the reservation buffer (ADR-0050).</summary>
    public TimeSpan StartEarlyLimit { get; }
    /// <summary>A GoTo's AcceptBy is its issue time plus this. Initial value, not measured yet.</summary>
    public TimeSpan AcceptWindow { get; }
    /// <summary>An accepted GoTo with no terminal result after this is UNKNOWN. Initial value, not measured yet.</summary>
    public TimeSpan LegResultTimeout { get; }
    public TimeSpan SweepInterval { get; }
    /// <summary>
    /// How far the reported arrivedPose may be from the target and still count as arrived: 0.7 m, shared by the POI check and
    /// the route test run (ADR-0098; it was 0.5 m under ADR-0095).
    /// </summary>
    public double ArrivalToleranceMeters { get; }
    /// <summary>180 means the heading is recorded, not checked (ADR-0095).</summary>
    public double ArrivalToleranceDegrees { get; }
    public TimeSpan NavCommandTimeout { get; }
    /// <summary>
    /// FleetCommands:NavStartTimeout, in seconds: how long the robot waits for the Nav2 lifecycle after a StartNav. Sent with
    /// the command. The server waits <see cref="NavCommandTimeout"/> longer, for the launch, the stop after a timeout and the result.
    /// </summary>
    public TimeSpan NavStartTimeout { get; }
}
