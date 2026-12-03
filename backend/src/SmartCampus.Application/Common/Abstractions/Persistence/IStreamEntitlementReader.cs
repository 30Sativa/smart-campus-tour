namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>Unlocked reads for ADR-0055: may this Student session watch this robot's camera now.</summary>
public interface IStreamEntitlementReader
{
    /// <summary>
    /// True when the session is open, unexpired, on an unrevoked, unexpired invitation of an active ACCEPTED row, and its
    /// Tour is RUNNING with <c>AssignedRobotId</c> = that robot, or SCHEDULED/READY (the waiting room) with an
    /// unreleased reservation on it. Robot codes compare as the database collation does.
    /// </summary>
    Task<bool> StudentSessionMayWatchAsync(Guid sessionId, string robotCode, DateTimeOffset now, CancellationToken ct);

    /// <summary>
    /// ADR-0063: the same session rules, and the session's Tour is <paramref name="tourId"/>, RUNNING, with a fallback
    /// video. Not tied to a robot: the video is not the camera.
    /// </summary>
    Task<bool> StudentSessionMayWatchFallbackAsync(Guid sessionId, Guid tourId, DateTimeOffset now, CancellationToken ct);

    /// <summary>ADR-0072: the same session rules, and the session's Tour is <paramref name="tourId"/>, in any state.</summary>
    Task<bool> StudentSessionIsInTourAsync(Guid sessionId, Guid tourId, DateTimeOffset now, CancellationToken ct);

    /// <summary>ADR-0063: the stored fallback video reference of a RUNNING Tour, or null.</summary>
    Task<string?> RunningTourFallbackVideoAsync(Guid tourId, CancellationToken ct);

    /// <summary>ADR-0075 stage 2: where a RUNNING Tour with a fallback video is on its route, with the newest marks; null otherwise.</summary>
    Task<FallbackVideoRuntime?> RunningTourFallbackRuntimeAsync(Guid tourId, CancellationToken ct);
}

/// <summary>The Tour's runtime place, newest marks and newest video switch, including its Operator-selected POI.</summary>
public sealed record FallbackVideoRuntime(string VideoUrl, string? CurrentStep, Guid? CurrentRevisionStopId,
    Guid? LastArrivedRevisionStopId, Guid? CurrentStopVisitId, string? MarksJson, long? VideoSwitchId = null, string? VideoSwitchJson = null);
