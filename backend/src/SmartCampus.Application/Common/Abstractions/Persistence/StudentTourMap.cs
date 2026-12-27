namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// ADR-0099: how to place map-frame poses on the scanned image of the Tour's map version, copied from its ROS YAML.
/// <c>Sha256</c> is the lowercase hex hash of the stored map package, the ETag of <c>/map</c>.
/// </summary>
public sealed record StudentTourMap(int Width, int Height, decimal Resolution, decimal OriginX, decimal OriginY,
    decimal OriginYaw, bool Negate, decimal OccupiedThreshold, decimal FreeThreshold, string Sha256);
