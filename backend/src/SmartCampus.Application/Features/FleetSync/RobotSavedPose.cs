using System.Text.Json;
using System.Text.Json.Serialization;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetSync;

/// <summary>
/// ADR-0100 (17/12/2026 update): the robot's last map pose, saved by fleet_bridge while navigation ran and stored on
/// <c>dbo.Robots</c> as JSON. It is read back only for the robot's assigned map version, so a pose of an older map is
/// never offered, even before the clear on reassignment is written.
/// </summary>
public static class RobotSavedPose
{
    public const int MaximumJsonLength = 400;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        NumberHandling = JsonNumberHandling.Strict,
    };

    /// <summary>A report value worth storing: finite, inside ±10 km, |yaw| ≤ 360°, a UTC savedAt not after now + skew.</summary>
    public static bool IsValid(FleetSavedPose pose, DateTimeOffset now, TimeSpan futureSkew) =>
        IsCoordinate(pose.X) && IsCoordinate(pose.Y) && double.IsFinite(pose.YawDeg) && Math.Abs(pose.YawDeg) <= 360 &&
        pose.MapVersionId != Guid.Empty && pose.SavedAt.Offset == TimeSpan.Zero &&
        pose.SavedAt > DateTimeOffset.UnixEpoch && pose.SavedAt <= now + futureSkew;

    public static string Serialize(FleetSavedPose pose) =>
        JsonSerializer.Serialize(new Stored(pose.X, pose.Y, pose.YawDeg, pose.MapVersionId, pose.SavedAt), Json);

    /// <summary>The stored pose when it belongs to the robot's assigned map version; otherwise null.</summary>
    public static FleetSavedPose? ForAssignedMap(Robot robot)
    {
        if (robot.LastSavedPoseJson is not { } json || robot.LastSavedPoseAt is null || robot.AssignedMapVersionId is not { } assigned)
            return null;
        try
        {
            var stored = JsonSerializer.Deserialize<Stored>(json, Json);
            if (stored is null || stored.MapVersionId != assigned) return null;
            return new FleetSavedPose(stored.X, stored.Y, stored.YawDeg, stored.MapVersionId, stored.SavedAt);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static bool IsCoordinate(double value) => double.IsFinite(value) && Math.Abs(value) <= 10_000;

    private sealed record Stored(double X, double Y, double YawDeg, Guid MapVersionId, DateTimeOffset SavedAt);
}
