namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// ADR-0099: how to place map-frame poses on the scanned image of the Tour's map version, copied from its ROS YAML.
/// <c>Sha256</c> is the lowercase hex hash of the stored map package, the ETag of <c>/map</c>.
/// </summary>
public sealed record StudentTourMap(int Width, int Height, decimal Resolution, decimal OriginX, decimal OriginY,
    decimal OriginYaw, bool Negate, decimal OccupiedThreshold, decimal FreeThreshold, string Sha256);

/// <summary>
/// ADR-0100: the active uploaded 3D model of the Tour's map version and its similarity fit from the ROS <c>map</c> frame
/// to the model plan (plan = Scale * R(Theta) * map + (X0, Y0); model point (x, z) is plan (x, -z)). <c>Z0</c> (v1.43)
/// lifts the scan, and so the robot, along the model's vertical axis, in metres.
/// </summary>
public sealed record StudentTourModel(string Url, double Theta, double Scale, double X0, double Y0, double Z0 = 0);
