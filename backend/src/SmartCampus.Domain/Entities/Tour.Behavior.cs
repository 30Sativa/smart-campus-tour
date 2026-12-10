namespace SmartCampus.Domain.Entities;

public partial class Tour
{
    public bool CanAdvance => State == TourRuntime.Running && OperationalStatus == TourRuntime.Normal &&
        CurrentStep is TourRuntime.Observing or TourRuntime.Initializing;

    /// <summary>The robot is driving a leg the Operator may pause.</summary>
    public bool IsOnALeg => State == TourRuntime.Running && OperationalStatus == TourRuntime.Normal &&
        CurrentStep is TourRuntime.Navigating or TourRuntime.ReturningToEnd;

    public void Start(Guid robotId, DateTimeOffset now)
    {
        State = TourRuntime.Running;
        AssignedRobotId = robotId;
        OperationalStatus = TourRuntime.Normal;
        StartedAt = now;
        UpdatedAt = now;
    }

    /// <summary>Opened without a leg: viewers, camera and head are live, the robot waits for the Operator to depart.</summary>
    public void WaitAtStart(DateTimeOffset now)
    {
        CurrentStep = TourRuntime.Initializing;
        UpdatedAt = now;
    }

    /// <summary>The paused leg has ended; the Tour keeps its target so Retry resumes it with a new leg.</summary>
    public void Pause(DateTimeOffset now)
    {
        OperationalStatus = TourRuntime.Paused;
        AssistanceReason = null;
        UpdatedAt = now;
    }

    /// <summary>The Tour's current leg; a null <paramref name="stopId"/> is the leg to the end pose.</summary>
    public void BeginLeg(Guid legId, string legKind, Guid? stopId, DateTimeOffset now)
    {
        CurrentLegId = legId;
        CurrentLegKind = legKind;
        CurrentRevisionStopId = stopId;
        CurrentStep = legKind == RobotLegKinds.ToEnd ? TourRuntime.ReturningToEnd : TourRuntime.Navigating;
        UpdatedAt = now;
    }

    /// <summary>D12: <paramref name="dwellDeadline"/> is shown to Staff only; nothing leaves the POI when it passes.</summary>
    public void ArriveAtStop(Guid stopId, DateTimeOffset dwellDeadline, DateTimeOffset now)
    {
        LastArrivedRevisionStopId = stopId;
        CurrentStopVisitId = Guid.NewGuid();
        StopVisitClosedAt = null;
        DwellDeadlineAt = dwellDeadline;
        CurrentStep = TourRuntime.Observing;
        UpdatedAt = now;
    }

    public void CloseVisit(DateTimeOffset now)
    {
        StopVisitClosedAt = now;
        DwellDeadlineAt = null;
        UpdatedAt = now;
    }

    public void RequireAssistance(string reason, DateTimeOffset now)
    {
        OperationalStatus = TourRuntime.NeedsAssistance;
        AssistanceReason = reason;
        UpdatedAt = now;
    }

    public void ClearAssistance(DateTimeOffset now)
    {
        OperationalStatus = TourRuntime.Normal;
        AssistanceReason = null;
        UpdatedAt = now;
    }

    /// <summary>Nothing here proves the robot stopped; it stays held until inspection (ADR-0043 D13).</summary>
    public void EndEarly(string reason, DateTimeOffset now)
    {
        State = TourRuntime.Cancelled;
        EndedAt = now;
        EndReason = reason;
        DwellDeadlineAt = null;
        UpdatedAt = now;
    }

    /// <summary>After a restart nothing continues by itself and no dwell timer comes back.</summary>
    public void InterruptByRestart(DateTimeOffset now)
    {
        DwellDeadlineAt = null;
        // A paused Tour is already stopped and waiting for its Operator, which says more than the restart does.
        if (OperationalStatus is not (TourRuntime.NeedsAssistance or TourRuntime.Paused))
            RequireAssistance(TourRuntime.BackendRestarted, now);
        UpdatedAt = now;
    }

    public void Complete(DateTimeOffset now)
    {
        State = TourRuntime.Completed;
        EndedAt = now;
        UpdatedAt = now;
    }

    public bool HasExecutionState => StartedAt.HasValue || EndedAt.HasValue || AssignedRobotId.HasValue ||
        ActiveRouteId != RouteId || OperationalStatus is not null || AssistanceReason is not null ||
        CurrentStep is not null || CurrentLegId.HasValue || CurrentLegKind is not null ||
        CurrentRouteStopId.HasValue || LastArrivedRouteStopId.HasValue ||
        CurrentRevisionStopId.HasValue || LastArrivedRevisionStopId.HasValue || CurrentStopVisitId.HasValue ||
        StopVisitClosedAt.HasValue || CurrentHeadCommandId.HasValue || IsHeld || DwellDeadlineAt.HasValue;

    public bool CanEditPreparation => State == "SCHEDULED" && !HasExecutionState;
    public bool CanCancelBeforeStart => State is "SCHEDULED" or "READY" && !HasExecutionState;
    public bool CanReopenBeforeStart => State == "READY" && !HasExecutionState;

    /// <summary>
    /// True when the robot is stopped and the Operator can retry/resume the last leg (ADR-0043).
    /// Never true for UNKNOWN or RECONCILED commands, since the old goal may still run.
    /// </summary>
    public bool CanRetryLeg(RobotCommand? previous) =>
        State == TourRuntime.Running && previous is not null &&
        (OperationalStatus == TourRuntime.Paused
            ? IsResumableCommand(previous)
            : OperationalStatus == TourRuntime.NeedsAssistance && CanRetryAssistance(previous));

    /// <summary>True when the robot is stopped and the Operator could otherwise advance or retry/resume.</summary>
    public bool CanSkipStop(RobotCommand? previous) =>
        CanAdvance || CanRetryLeg(previous);

    /// <summary>
    /// ADR-0087: after a backend restart the Operator takes the Tour back without a new command when the stored state
    /// already says where the robot stands: at the start with no leg, or after the current leg ARRIVED (before or after
    /// the restart). A leg that ended otherwise is <see cref="CanRetryLeg"/>'s; an open, UNKNOWN or RECONCILED one is never.
    /// </summary>
    public bool CanContinueAfterRestart(RobotCommand? current) =>
        State == TourRuntime.Running && OperationalStatus == TourRuntime.NeedsAssistance &&
        AssistanceReason == TourRuntime.BackendRestarted &&
        (current is null ? CurrentStep == TourRuntime.Initializing : current.State == RobotCommandStates.Arrived);

    /// <summary>ADR-0087: the current leg ARRIVED after the restart, so the Tour has not opened the visit or completed yet.</summary>
    public bool HasArrivalToApply(RobotCommand current) =>
        current.State == RobotCommandStates.Arrived && CurrentStep is TourRuntime.Navigating or TourRuntime.ReturningToEnd;

    private static bool IsResumableCommand(RobotCommand previous) =>
        previous.State is RobotCommandStates.Cancelled or RobotCommandStates.Failed or RobotCommandStates.Rejected ||
        (previous.State == RobotCommandStates.Expired && previous.DeliveredStreamId is null);

    // ADR-0087: after a restart the leg's own stored end decides, as it would have without the restart. The restart
    // withdrew a PENDING GoTo (EXPIRED, never delivered); a delivered one may have ended since.
    private bool CanRetryAssistance(RobotCommand previous) =>
        (AssistanceReason == TourRuntime.NavigationFailed && previous.State == RobotCommandStates.Failed) ||
        (AssistanceReason == TourRuntime.CommandRejected && previous.State == RobotCommandStates.Rejected) ||
        (AssistanceReason is TourRuntime.CommandExpired or TourRuntime.RobotDisconnected &&
         previous.State == RobotCommandStates.Expired && previous.DeliveredStreamId is null) ||
        (AssistanceReason == TourRuntime.BackendRestarted && IsResumableCommand(previous));
}
