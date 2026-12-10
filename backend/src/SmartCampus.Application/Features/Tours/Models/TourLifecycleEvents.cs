using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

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
