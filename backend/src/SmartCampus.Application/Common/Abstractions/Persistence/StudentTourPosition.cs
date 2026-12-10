using SmartCampus.Application.Common.Abstractions.Assistant;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <param name="NarrationRevisionId">ADR-0081: the approved narration revision a versioned route stop snapshotted; null on a legacy route.</param>
/// <summary>A stop's pose in the map frame of the route the Tour runs (ADR-0091).</summary>
public sealed record StudentTourPosition(decimal X, decimal Y, decimal Yaw);
