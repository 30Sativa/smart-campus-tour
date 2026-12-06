using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

public sealed record TourInput(string Name, string? Description, Guid RouteId,
    DateTimeOffset ScheduledStartAt, string? FallbackVideoUrl,
    // ADR-0075 stage 2: null keeps the marks of the current video; a list replaces them.
    IReadOnlyList<FallbackVideoMark>? FallbackVideoMarks = null);
/// <summary>
/// A Tour on a shift names its <see cref="ScheduledStartAt"/>. A quick Tour (ADR-0053) names a
/// <see cref="ShortNoticeReason"/> and no start: the server sets its latest Start.
/// </summary>
public sealed record CreateTourInput(string Name, string? Description, Guid RouteRevisionId, string RobotCode,
    Guid OperatorUserId, DateTimeOffset? ScheduledStartAt, string? FallbackVideoUrl, int Capacity, string? ShortNoticeReason = null,
    IReadOnlyList<FallbackVideoMark>? FallbackVideoMarks = null);
/// <summary>
/// <see cref="OperatorUserId"/> keeps the Tours that account operates; <see cref="NeedsReconcile"/> keeps the Tours with an
/// UNKNOWN GoTo, in any state. <see cref="IncludeReadyBlockers"/> evaluates READY for each SCHEDULED row of the page, the
/// same advisory read as the Tour detail, so the page size is capped (see the validator).
/// </summary>
public sealed record TourListRequest(string? Search, string Sort, int Page, int Size,
    string? State, DateTimeOffset? From, DateTimeOffset? To, string? Phase = null, DateTimeOffset Now = default,
    Guid? OperatorUserId = null, bool NeedsReconcile = false, bool IncludeReadyBlockers = false);
/// <summary>The Staff list's groupings of Tour state; a single <see cref="TourListRequest.State"/> cannot express them.</summary>
public static class TourPhases
{
    public const string Upcoming = "UPCOMING";
    public const string Running = "RUNNING";
    public const string Finished = "FINISHED";
}
/// <summary>
/// <see cref="LatestStartAt"/> is the last moment Start is accepted (published time + StartLateLimit);
/// <see cref="AutoCancelAt"/> is when the system cancels the Tour if it has not started (<see cref="TourAutoCancel.HoldEndsAt"/>).
/// Both are set by the query handlers while the Tour is SCHEDULED or READY and are null otherwise, so no screen recomputes them.
/// </summary>
public sealed record TourSummary(Guid Id, string Name, string? Description, Guid RouteId, string RouteName,
    Guid ActiveRouteId, DateTimeOffset ScheduledStartAt, string State, Guid CreatedByUserId,
    DateTimeOffset CreatedAt, DateTimeOffset? UpdatedAt, string RowVersion,
    int RegistrationCount, int InvitationCount, Guid? RouteRevisionId, TourReservationView? Reservation = null,
    TourExecutionSummary? Execution = null, RouteTestParticipantView? Operator = null,
    IReadOnlyList<ConflictBlocker>? ReadyBlockers = null, int Capacity = 0, int HeldSeats = 0,
    DateTimeOffset? RegistrationClosesAt = null, bool IsShortNotice = false,
    DateTimeOffset? LatestStartAt = null, DateTimeOffset? AutoCancelAt = null,
    DateTimeOffset? StartedAt = null, DateTimeOffset? EndedAt = null, string? EndReason = null);
/// <summary>
/// Read-only situation of a Tour for list rows. <see cref="CommandState"/> is the current leg's GoTo, the command
/// <c>GetTour</c> shows. <see cref="NeedsReconcile"/> is true while any GoTo of the Tour is UNKNOWN, in any Tour state.
/// </summary>
public sealed record TourExecutionSummary(string? OperationalStatus, string? AssistanceReason, string? CurrentStep,
    string? CommandState, bool NeedsReconcile);
public sealed record TourUsage(bool HasRegistrations, bool HasAllowedBranches, bool HasOperationalHistory, bool HasRobotOwnership)
{
    public bool LocksScheduleAndRoute => HasRegistrations || HasAllowedBranches || HasOperationalHistory || HasRobotOwnership;
}
/// <summary><see cref="ReadyBlockers"/> lists every READY condition the Tour fails now; empty when it can be marked READY.</summary>
public sealed record TourPermissions(bool CanEditMetadata, bool CanChangeScheduleAndRoute, bool CanCancel, bool CanDelete = false,
    bool CanMarkReady = false, bool CanReopen = false, IReadOnlyList<ConflictBlocker>? ReadyBlockers = null,
    bool CanChangeCapacity = false, bool CanChangeOperator = false, int MaxCapacity = 0,
    // ADR-0067: before Start a versioned Tour may take the newest approved narration of its POIs.
    bool CanRefreshNarration = false);
public sealed record TourReservationView(string RobotCode, DateTimeOffset StartsAt, DateTimeOffset EndsAt,
    int MeasuredDurationSeconds, DateTimeOffset? ReleasedAt, int ExpectedDurationSeconds);
/// <summary>One shift on one day: <see cref="Time"/> is the Tour start, the reservation is the whole shift.</summary>
public sealed record TourSlotView(string Time, DateTimeOffset StartsAt, bool Available, string? ReasonCode, string? Reason,
    DateTimeOffset? ReservationStartsAt, DateTimeOffset? ReservationEndsAt, DateTimeOffset RegistrationClosesAt,
    string ShiftCode, string ShiftName, int MaxDurationSeconds);
public sealed record TourSlotDay(DateOnly Date, IReadOnlyList<TourSlotView> Slots);
public sealed record TourSlotsView(Guid RouteRevisionId, string RobotCode, int? MeasuredDurationSeconds,
    int? ExpectedDurationSeconds, IReadOnlyList<TourSlotDay> Days, int RecommendedMaxSeconds, int MaxCapacity = 0);
/// <summary>
/// A configured shift on one day, for drawing the calendar before a route or robot is chosen. <see cref="Tours"/>, sent only
/// on the Admin schedule, lists the Tours not cancelled that stop the shift being closed; null when not asked for.
/// </summary>
public sealed record TourShiftView(string Code, string Name, DateTimeOffset StartsAt, DateTimeOffset EndsAt,
    DateTimeOffset TourStartsAt, string Time, int MaxDurationSeconds, TourShiftBlockView? Block,
    IReadOnlyList<TourShiftTourView>? Tours = null);
/// <summary>A Tour occupying a shift or day that Admin may want to close.</summary>
public sealed record TourShiftTourView(Guid Id, string Name, DateTimeOffset ScheduledStartAt, string State, bool IsShortNotice,
    DateTimeOffset RegistrationClosesAt);
/// <summary>The Admin block closing a shift; <see cref="Scope"/> says whether it covers the whole day.</summary>
public sealed record TourShiftBlockView(Guid Id, string Scope, string Reason);
public static class ScheduleBlockScope { public const string Day = "DAY"; public const string Shift = "SHIFT"; }
/// <summary><see cref="Tours"/>: as on <see cref="TourShiftView"/>, for closing the whole day.</summary>
public sealed record TourShiftDay(DateOnly Date, IReadOnlyList<TourShiftView> Shifts, IReadOnlyList<TourShiftTourView>? Tours = null);
/// <summary>
/// <see cref="QuickTourWaitMinutes"/>: how long a quick Tour waits to be started (ADR-0053).
/// <see cref="EstimatedSpeedMetersPerSecond"/>: the speed <see cref="TourSchedule.EstimatedDurationSeconds"/> uses
/// (Tours:EstimatedSpeedMetersPerSecond), so the route form estimates an unsaved draft by the same rule
/// (web/src/features/administration/routes/route-estimate.ts).
/// </summary>
public sealed record TourShiftsView(IReadOnlyList<TourShiftDay> Days, int RecommendedMaxSeconds, int QuickTourWaitMinutes,
    double EstimatedSpeedMetersPerSecond = TourScheduleSettings.DefaultEstimatedSpeedMetersPerSecond);
public sealed record TourTargetView(RouteTestParticipantView? Operator, TourReservationView? Reservation);
/// <summary>A Tour scheduled from a revision has null Route/ActiveRoute and carries RouteRevision instead.</summary>
public sealed record TourDetails(TourSummary Tour, RouteDetails? Route, RouteDetails? ActiveRoute,
    string? FallbackVideoUrl, DateTimeOffset? StartedAt, DateTimeOffset? EndedAt, string? EndReason,
    TourUsage Usage, TourPermissions Permissions, RouteRevisionView? RouteRevision,
    RouteTestParticipantView? Operator, TourReservationView? Reservation,
    TourExecutionView? Execution = null, TourAllowedActions? AllowedActions = null,
    TourBallotView? Ballot = null, Guid? LeadingStopId = null, TourNextTargetView? NextTarget = null,
    IReadOnlyList<TourStopProgressView>? StopProgress = null,
    // ADR-0065 rule 8: on a voting route whose current leg has stopped, where Retry/Resume would go; null otherwise.
    TourNextTargetView? RetryTarget = null,
    // ADR-0065 addendum: while a ballot shows, how many Viewers are accepted and in the room, for the vote turnout.
    TourViewerPresence? Viewers = null, DateTimeOffset? OperatorLastSeenAt = null,
    DateTimeOffset? OperatorDisconnectedSince = null, int OperatorDisconnectEndEarlyMinutes = 5,
    TourEndedEarlyView? EndedEarlyByBackupStaff = null,
    // ADR-0075: what Viewers of a RUNNING Tour watch and the newest switch; null outside RUNNING.
    TourVideoModeView? Video = null,
    // ADR-0075 stage 2: where each POI starts in the current fallback video, in recording order; empty without marks.
    IReadOnlyList<FallbackVideoMark>? FallbackVideoMarks = null,
    // Who marked the Tour READY (the latest READY not followed by a reopen) and who last reopened it, if anyone.
    ActorStamp? ReadyBy = null, ActorStamp? LastReopenedBy = null,
    // ADR-0080 amendment: the narration Viewers hear at the current stop, for the Operator's recorder; null otherwise.
    TourNarrationNowView? Narration = null);
public sealed record TourEndedEarlyView(Guid ActorUserId, string ActorName, Guid? OperatorUserId, string? OperatorName,
    DateTimeOffset? OperatorLastSeenAt);
/// <summary>A READY or REOPENED TourEvent with its actor's name, in event order.</summary>
public sealed record TourLifecycleStamp(string EventType, ActorStamp Actor);
/// <summary>The running state of a Tour: null fields until Start; <see cref="DwellDeadlineAt"/> is display only (ADR-0043 D12).</summary>
public sealed record TourExecutionView(string State, string? OperationalStatus, string? AssistanceReason, string? CurrentStep,
    Guid? CurrentLegId, string? CurrentLegKind, Guid? CurrentRevisionStopId, Guid? LastArrivedRevisionStopId,
    DateTimeOffset? DwellDeadlineAt, TourCommandView? Command, TourAutoAdvanceView? AutoAdvance = null);
/// <summary><see cref="CancelRequested"/>: the Operator paused this leg and the robot has not reported its end yet.</summary>
public sealed record TourCommandView(Guid Id, string Kind, string State, string? Outcome, string? ReasonCode, bool CancelRequested = false);
/// <summary>The Operator's automatic departure switch; <see cref="BlockedReason"/> says why this visit's attempt did not leave.</summary>
public sealed record TourAutoAdvanceView(bool Enabled, string? BlockedReason);
/// <summary>Advisory for the caller; Start and Next recheck under locks. <see cref="BlockedBy"/> holds check ids, or a state reason code.</summary>
public sealed record TourActionAvailability(bool Allowed, string? Reason, IReadOnlyList<string> BlockedBy);
/// <summary>
/// <see cref="Open"/> is Start with HoldAtStart (the robot's localization and motion readiness are shown, not required);
/// <see cref="Pause"/> stops the current leg; <see cref="Skip"/> skips the POI the robot would go to next;
/// <see cref="ContinueAfterRestart"/> takes the Tour back after a backend restart without a command (ADR-0087).
/// </summary>
public sealed record TourAllowedActions(TourActionAvailability Start, TourActionAvailability Next, TourActionAvailability EndEarly,
    TourActionAvailability RetryLeg, TourActionAvailability Reconcile, TourActionAvailability? Open = null,
    TourActionAvailability? Pause = null, TourActionAvailability? Skip = null, TourActionAvailability? ContinueAfterRestart = null);
public sealed record TourMutationResult(Guid Id);
public sealed record TourViewerPresence(int Accepted, int Joined);
/// <summary>TourEvent types and receipt actions. Short-notice creation, READY and Reopen are not operational use of the Tour; the rest are.</summary>
public static class TourLifecycleEvents
{
    public const string CreatedShortNotice = "TOUR_CREATED_SHORT_NOTICE";
    public const string Ready = "TOUR_READY";
    public const string Reopened = "TOUR_REOPENED";
    public const string Started = "TOUR_STARTED";
    public const string Next = "TOUR_NEXT";
    /// <summary>The first leg of a Tour opened with HoldAtStart; carries the on-site confirmations.</summary>
    public const string Departed = "TOUR_DEPARTED";
    public const string Pause = "TOUR_PAUSE";
    public const string PauseRequested = "LEG_PAUSE_REQUESTED";
    public const string Paused = "TOUR_PAUSED";
    public const string Skip = "TOUR_SKIP";
    public const string StopSkipped = "STOP_SKIPPED";
    public const string AutoAdvanced = "TOUR_AUTO_ADVANCED";
    public const string AutoAdvanceBlocked = "TOUR_AUTO_ADVANCE_BLOCKED";
    public const string Completed = "TOUR_COMPLETED";
    public const string LegDispatchRequested = "LEG_DISPATCH_REQUESTED";
    public const string VisitClosed = "VISIT_CLOSED";
    /// <summary>ADR-0071: the robot reached a POI. StopVisitId is the new visit, DataJson <c>{"stopId"}</c> its revision stop.</summary>
    public const string StopArrived = "STOP_ARRIVED";
    public const string LegAccepted = "LEG_ACCEPTED";
    public const string LegRejected = "LEG_REJECTED";
    public const string LegTerminal = "LEG_TERMINAL";
    public const string EndedEarly = "TOUR_ENDED_EARLY";
    public const string LegRetried = "TOUR_LEG_RETRIED";
    public const string LegWithdrawn = "LEG_WITHDRAWN";
    public const string LegCancelRequested = "LEG_CANCEL_REQUESTED";
    public const string CommandDelivered = "COMMAND_DELIVERED";
    public const string CommandExpired = "COMMAND_EXPIRED";
    public const string CommandUnknown = "COMMAND_UNKNOWN";
    public const string CommandReconciled = "COMMAND_RECONCILED";
    public const string BackendRestarted = "TOUR_BACKEND_RESTARTED";
    /// <summary>ADR-0087: the Operator took a Tour back after a restart from its stored state; CommandId and ReasonCode name the leg's command and its state.</summary>
    public const string ContinuedAfterRestart = "TOUR_CONTINUED_AFTER_RESTART";
    public const string InspectionReleased = "ROBOT_INSPECTION_RELEASED";
    public const string DispatchChanged = "ROBOT_DISPATCH_CHANGED";
    public const string CapacityChanged = "TOUR_CAPACITY_CHANGED";
    public const string OperatorChanged = "TOUR_OPERATOR_CHANGED";
    /// <summary>ADR-0067: the Tour moved to a revision of its route that differs only in approved narration.</summary>
    public const string NarrationRefreshed = "TOUR_NARRATION_REFRESHED";
    /// <summary>ADR-0065: a voting Tour closed a ballot and chose its next POI; DataJson holds the counts, winner and reason.</summary>
    public const string NextStopChosen = "NEXT_STOP_CHOSEN";
    public const string StopLocked = "STOP_LOCKED";
    public const string StopUnlocked = "STOP_UNLOCKED";
    /// <summary>ADR-0075: the Operator switched Viewers to the fallback video. ActorUserId and ReasonNote say who and why.</summary>
    public const string VideoFallbackStarted = "VIDEO_FALLBACK_STARTED";
    /// <summary>ADR-0075: the Operator switched Viewers back to the live picture.</summary>
    public const string VideoLiveRestored = "VIDEO_LIVE_RESTORED";
    /// <summary>ADR-0075 stage 2: Staff set the second each POI starts in the fallback video; DataJson names the video and the marks.</summary>
    public const string FallbackVideoMarksSet = "FALLBACK_VIDEO_MARKS_SET";
    /// <summary>ADR-0075 stage 2: while Viewers watch the fallback video, the Operator chose the POI it plays from; DataJson names the stop.</summary>
    public const string FallbackVideoPoiSelected = "FALLBACK_VIDEO_POI_SELECTED";
}
