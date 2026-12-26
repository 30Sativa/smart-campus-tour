using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Application.Features.Tours.VideoMode;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface ITourManagementRepository
{
    Task<IAsyncDisposable> BeginReadAsync(Guid id, CancellationToken ct);
    /// <summary>The Tour's TOUR_READY and TOUR_REOPENED events with an actor, oldest first.</summary>
    Task<IReadOnlyList<TourLifecycleStamp>> ListLifecycleStampsAsync(Guid tourId, CancellationToken ct);
    /// <summary>Serializes an actor/request pair using a transaction-owned application lock; call before the Tour root lock.</summary>
    Task LockRequestAsync(Guid actor, Guid requestId, CancellationToken ct);
    Task<AuditLog?> FindRequestAsync(Guid actor, Guid requestId, CancellationToken ct);
    Task<PagedResult<TourSummary>> ListAsync(TourListRequest request, CancellationToken ct);
    Task<Tour?> FindAsync(Guid id, CancellationToken ct);
    /// <summary>Explicit short transaction: Tour root first; only the RUNNING Tour's Operator, throttled to 10s.</summary>
    Task RecordOperatorContactAsync(Guid tourId, Guid actor, DateTimeOffset now, CancellationToken ct);
    /// <summary>Caller holds the shared Tour root; does not update Tours or its RowVersion.</summary>
    Task SetOperatorLastSeenAsync(Guid tourId, DateTimeOffset now, CancellationToken ct);
    Task<DateTimeOffset?> GetOperatorLastSeenAsync(Guid tourId, CancellationToken ct);
    Task<IReadOnlyList<Guid>> GetEndedEarlyNoticeRegistrationIdsAsync(Guid tourId, CancellationToken ct);
    Task<TourEndedEarlyView?> GetEndedEarlyAsync(Guid tourId, CancellationToken ct);
    /// <summary>ADR-0075: the Tour's video mode from its newest video switch event; LIVE when it never switched.</summary>
    Task<TourVideoModeView> GetVideoModeAsync(Guid tourId, CancellationToken ct);
    /// <summary>ADR-0075 stage 2: the newest fallback video marks of the Tour, with the video they were set for; null for none.</summary>
    Task<FallbackVideoMarksData?> GetFallbackVideoMarksAsync(Guid tourId, CancellationToken ct);
    Task<TourSummary?> GetSummaryAsync(Guid id, CancellationToken ct);
    Task<TourUsage> GetUsageAsync(Guid id, CancellationToken ct);
    /// <summary>Tracked registrations without roster history; caller must hold the shared Tour root lock.</summary>
    Task<IReadOnlyList<GroupRegistration>> LoadCancellationRegistrationsAsync(Guid id, CancellationToken ct);
    /// <summary>Serializes reservation changes for one robot; call after the Tour root lock.</summary>
    Task LockRobotReservationsAsync(Guid robotId, CancellationToken ct);
    Task<IReadOnlyList<TourReservationHold>> GetActiveReservationsAsync(Guid robotId, DateTimeOffset startsAt, DateTimeOffset endsAt, CancellationToken ct);
    /// <summary>Tracked; caller must hold the Tour root lock.</summary>
    Task<TourRobotReservation?> FindActiveReservationAsync(Guid id, CancellationToken ct);
    /// <summary>
    /// Ends the Tour's active hold when the Tour ends: EndsAt becomes <paramref name="endedAt"/>, never at or before StartsAt,
    /// and only if that is earlier. ReleasedAt stays for a pre-Start cancel (ADR-0047). Returns the previous EndsAt when it moved.
    /// Caller holds the Tour root lock.
    /// </summary>
    Task<DateTimeOffset?> EndHoldAsync(Guid tourId, DateTimeOffset endedAt, CancellationToken ct);
    /// <summary>
    /// True when a Tour holding the robot is in NEEDS_ASSISTANCE: the Tour named by <c>Robots.CurrentTourId</c>, or a RUNNING
    /// Tour assigned to it (the open-incident stand-in of ADR-0042 open decision 3).
    /// </summary>
    Task<bool> HasRobotTourNeedingAssistanceAsync(Guid robotId, Guid? exceptTourId, CancellationToken ct);
    /// <summary>True while the robot has any open command; an UNKNOWN GoTo counts (ADR-0042 §4).</summary>
    Task<bool> HasOpenCommandAsync(Guid robotId, CancellationToken ct);
    /// <summary>Accepted viewing rows of the Tour and how many hold a live browser session, for an early Start (ADR-0050).</summary>
    Task<TourViewerPresence> GetViewerPresenceAsync(Guid tourId, DateTimeOffset now, CancellationToken ct);
    /// <summary>
    /// Sets Robots.CurrentTourId only if the robot is free and still dispatchable, in one UPDATE; false when it is not.
    /// UX_Robots_CurrentTour is the final guard. Caller holds the Tour root and robot reservation locks.
    /// </summary>
    Task<bool> TryClaimRobotAsync(Guid robotId, Guid tourId, DateTimeOffset now, CancellationToken ct);
    /// <summary>Clears Robots.CurrentTourId for this Tour unless the robot needs inspection (ADR-0043 D13); false when it stays held.</summary>
    Task<bool> ReleaseRobotAsync(Guid robotId, Guid tourId, CancellationToken ct);
    Task<RobotCommand?> FindCommandAsync(Guid id, CancellationToken ct);
    /// <summary>Tracked under an update lock; caller must hold the Tour root lock of the command's Tour.</summary>
    Task<RobotCommand?> LockCommandAsync(Guid id, CancellationToken ct);
    /// <summary>The GoTo of a leg, for the Tour detail.</summary>
    Task<RobotCommand?> FindLegCommandAsync(Guid legId, CancellationToken ct);
    /// <summary>The recorded result of one phase of a command, used to tell an exact repeat from a conflict.</summary>
    Task<TourEvent?> FindCommandEventAsync(Guid commandId, string eventType, CancellationToken ct);
    Task<TourTargetView> GetTargetAsync(Guid id, CancellationToken ct);
    void Add(Tour tour);
    void Add(TourRobotReservation reservation);
    void Add(RobotCommand command);
    /// <summary>Tracked under an update lock; caller holds the Tour root lock.</summary>
    Task<RobotCommand?> LockOpenGoToAsync(Guid tourId, CancellationToken ct);
    /// <summary>The live Cancel of a GoTo, tracked under an update lock; caller holds the Tour root lock.</summary>
    Task<RobotCommand?> LockOpenCancelAsync(Guid goToId, CancellationToken ct);
    /// <summary>Unlocked read: whether the GoTo has a live Cancel (a pause or End Early in flight).</summary>
    Task<bool> HasOpenCancelAsync(Guid goToId, CancellationToken ct);
    /// <summary>Candidates only, unlocked: each transition rechecks under its own locks.</summary>
    Task<IReadOnlyList<RobotCommand>> ListOpenCommandsAsync(CancellationToken ct);
    /// <summary>The Tour of the robot's open command, unlocked, so a poll knows which root lock to take first.</summary>
    Task<Guid?> FindOpenCommandTourAsync(Guid robotId, CancellationToken ct);
    /// <summary>Tracked under an update lock; finds the robot's open LoadMap command (ADR-0090).</summary>
    Task<RobotCommand?> LockOpenLoadMapAsync(Guid robotId, CancellationToken ct);
    /// <summary>Unlocked read of the robot's open LoadMap command (ADR-0090).</summary>
    Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken ct);
    /// <summary>Records successful LoadMap completion on RobotMapLoads without changing Robots.RowVersion (ADR-0090).</summary>
    Task RecordMapLoadSuccessAsync(Guid robotId, Guid? mapVersionId, byte[]? packageSha256, DateTimeOffset now, CancellationToken ct);
    /// <summary>Records LoadMap failure on RobotMapLoads while keeping previously loaded map intact (ADR-0090).</summary>
    Task RecordMapLoadFailureAsync(Guid robotId, string reasonCode, DateTimeOffset now, CancellationToken ct);
    Task<IReadOnlyList<Guid>> ListRunningTourIdsAsync(CancellationToken ct);
    /// <summary>
    /// SCHEDULED/READY Tours whose robot hold ended by now (ADR-0047), unlocked candidates oldest first: the active
    /// reservation's EndsAt, never before ScheduledStartAt + startLateLimit, which alone applies without a reservation.
    /// </summary>
    Task<IReadOnlyList<Guid>> ListOverdueUnstartedTourIdsAsync(DateTimeOffset now, TimeSpan startLateLimit, CancellationToken ct);
    /// <summary>SCHEDULED/READY Tours past T-24h that still hold an undecided row or email change, unlocked, soonest first (BR-05).</summary>
    Task<IReadOnlyList<Guid>> ListToursWithExpirableDecisionsAsync(DateTimeOffset expiresAtOrBefore, CancellationToken ct);
    /// <summary>Tracked active PENDING rows of the Tour; caller holds the Tour root lock.</summary>
    Task<IReadOnlyList<RosterRow>> LoadPendingRowsAsync(Guid tourId, CancellationToken ct);
    /// <summary>Tracked PENDING email changes of the Tour's active rows, with their row; caller holds the Tour root lock.</summary>
    Task<IReadOnlyList<RosterEmailChangeRequest>> LoadPendingEmailChangesAsync(Guid tourId, CancellationToken ct);
    /// <summary>Takes the update lock account deactivation takes, held through commit. Call after the Tour root lock.</summary>
    Task LockAccountAsync(Guid userId, CancellationToken ct);
    Task MarkRobotNeedsInspectionAsync(Guid robotId, CancellationToken ct);
    /// <summary>
    /// Clears the hold only if the robot still has this configuration version and is still held by this Tour (ADR-0104);
    /// raises the configuration version. False when either changed.
    /// </summary>
    Task<bool> ReleaseInspectionAsync(Guid robotId, int expectedConfigVersion, Guid? heldTourId, CancellationToken ct);
    /// <summary>A null version applies the change whatever the robot's configuration version is; either way it is raised.</summary>
    Task<bool> SetDispatchEnabledAsync(Guid robotId, int? expectedConfigVersion, bool enabled, CancellationToken ct);
    Task<AuditLog?> FindRobotRequestAsync(Guid actor, Guid requestId, CancellationToken ct);
    void AddAudit(AuditLog audit);
    void AddEvent(TourEvent tourEvent);
    void AddRouteChangeEvent(Tour tour, Guid previousRouteId, Guid actor, DateTimeOffset now);
}
