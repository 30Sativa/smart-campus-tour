namespace SmartCampus.Application.Common.Abstractions.Persistence;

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
