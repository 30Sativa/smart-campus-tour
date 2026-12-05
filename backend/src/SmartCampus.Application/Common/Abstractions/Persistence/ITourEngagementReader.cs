namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Raw facts of one Tour for the Staff engagement report (ADR-0071), read without locks. Nothing here names a person:
/// roster rows appear only as an id with their row type, sessions only as times and row ids, and questions only as counted events.
/// </summary>
public sealed record EngagementTourData(Guid Id, string Name, string State, DateTimeOffset ScheduledStartAt,
    DateTimeOffset? StartedAt, DateTimeOffset? EndedAt, string? RouteName,
    IReadOnlyList<EngagementStopData> Stops, IReadOnlyList<EngagementRowData> Rows, IReadOnlyList<EngagementEventData> Events,
    IReadOnlyList<EngagementVisitData> Visits, IReadOnlyList<EngagementVoteData> Votes, IReadOnlyList<EngagementSessionData> Sessions,
    Guid? RouteId = null, Guid? RouteRevisionId = null, string? EndReason = null, bool ViewerChoosesNextStop = false,
    int? PlannedDurationSeconds = null);

/// <summary>A stop of the Tour's route revision; <see cref="PoiId"/> is the POI proposal, stable across revisions.</summary>
public sealed record EngagementStopData(Guid StopId, Guid PoiId, string Name, int StopOrder, int PlannedDwellSeconds);

/// <summary>
/// An active ACCEPTED roster row; <see cref="Joined"/> is true once any browser session was opened for it.
/// <see cref="RevokedDuringTour"/> is true only if revoked before or while the Tour ended (not by post-tour 30-day retention).
/// </summary>
public sealed record EngagementRowData(Guid RowId, string RowType, bool Joined, bool RevokedDuringTour = false);

/// <summary>
/// A Tour event the report reads for stop metrics, Q&amp;A counts and the Tour timeline.
/// Never carries viewer identity or question text (BR-42).
/// </summary>
public sealed record EngagementEventData(string Type, DateTimeOffset At, Guid? StopVisitId, Guid? StopId, int? StopOrder,
    string? Phase, string? RowType, bool OutOfScope, string? ReasonCode = null, string? ReasonNote = null,
    Guid? WinnerStopId = null, int? WinnerVotes = null, string? CommandOutcome = null);

/// <summary>A TourStopVisits row of a voting Tour (ADR-0065); older Tours have these but no STOP_ARRIVED event.</summary>
public sealed record EngagementVisitData(Guid StopVisitId, Guid StopId, DateTimeOffset At, string Outcome,
    DateTimeOffset? BallotClosesAt = null, DateTimeOffset? BallotClosedAt = null, Guid? ChosenStopId = null,
    string? ChosenReason = null, int? ChosenVoteCount = null);

public sealed record EngagementVoteData(Guid StopVisitId, Guid RowId, Guid? ChosenStopId);

/// <summary>
/// One browser session of the Tour: when it was last seen, how it ended, and which roster row opened it.
/// <see cref="RosterRowId"/> is internal for per-row reconnect/drop-off accuracy and is never returned in any API DTO.
/// </summary>
public sealed record EngagementSessionData(DateTimeOffset CreatedAt, DateTimeOffset? LastSeenAt, DateTimeOffset? EndedAt,
    string? EndReason, Guid? RosterRowId = null);

/// <summary>A distinct route that had ended or cancelled Tours in a period, for Period Analytics filtering.</summary>
public sealed record EngagementRouteOptionData(Guid RouteId, string Name);

public interface ITourEngagementReader
{
    /// <summary>Null when the Tour does not exist.</summary>
    Task<EngagementTourData?> LoadAsync(Guid tourId, CancellationToken ct);

    /// <summary>
    /// Tours that started in [<paramref name="from"/>, <paramref name="to"/>) and have ended, newest first, at most
    /// <paramref name="max"/>.
    /// </summary>
    Task<IReadOnlyList<EngagementTourData>> ListEndedAsync(DateTimeOffset from, DateTimeOffset to, int max, CancellationToken ct);

    /// <summary>Filtered variant for Period Analytics (optional routeId and outcome: COMPLETED or ENDED_EARLY).</summary>
    Task<IReadOnlyList<EngagementTourData>> ListEndedAsync(DateTimeOffset from, DateTimeOffset to, int max,
        Guid? routeId, string? outcome, CancellationToken ct) => ListEndedAsync(from, to, max, ct);

    /// <summary>Count of Tours cancelled before starting whose scheduled start falls in [<paramref name="from"/>, <paramref name="to"/>).</summary>
    Task<int> CountCancelledBeforeStartAsync(DateTimeOffset from, DateTimeOffset to, Guid? routeId, CancellationToken ct) =>
        Task.FromResult(0);

    /// <summary>Distinct routes with ended or cancelled Tours in [<paramref name="from"/>, <paramref name="to"/>).</summary>
    Task<IReadOnlyList<EngagementRouteOptionData>> ListPeriodRoutesAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<EngagementRouteOptionData>>([]);
}

/// <summary>
/// Counts one answered Student question (ADR-0071). No question or answer text, session, row or person is stored: only the
/// Tour, the visit the robot was at, the phase, the asking row's type (individual or shared room) and whether the
/// assistant judged it out of scope.
/// </summary>
public interface IStudentQuestionEventRecorder
{
    Task RecordAsync(Guid tourId, string phase, string rowType, bool outOfScope, CancellationToken ct);
}
