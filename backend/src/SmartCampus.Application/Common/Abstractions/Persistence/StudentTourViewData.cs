using SmartCampus.Application.Common.Abstractions.Assistant;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <param name="VideoEvent">ADR-0075: the Tour's newest video switch event type and time; null while it never switched.</param>
/// <param name="ArrivedAt">When the robot reached the stop of the current visit; null when none is recorded.</param>
/// <param name="MapKey">ADR-0091: map key of the route (revision) the Tour runs; null when unknown.</param>
public sealed record StudentTourViewData(string State, string? CurrentStep, string? OperationalStatus, bool IsHeld,
    Guid? CurrentPoiId, Guid? LastArrivedPoiId, IReadOnlyList<StudentTourStopData> Stops,
    string? VideoEvent = null, DateTimeOffset? VideoEventAt = null, DateTimeOffset? ArrivedAt = null,
    string? MapKey = null);
