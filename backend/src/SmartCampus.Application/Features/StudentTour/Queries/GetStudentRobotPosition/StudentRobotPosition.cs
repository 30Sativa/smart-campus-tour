using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetHead;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// ADR-0091: where the Tour's robot is, in the map frame of <see cref="MapKey"/>. <see cref="Yaw"/> and
/// <see cref="HeadYaw"/> are radians, counter-clockwise; <see cref="HeadYaw"/> is the camera head's direction in that
/// frame and is null while the head reports no referenced PAN angle. <see cref="Stale"/> follows Fleet Sync freshness.
/// <see cref="At"/> is when the robot captured the pose. <see cref="PlannedPath"/> (ADR-0091 update 11/12/2026) is the
/// robot's ADR-0082 Nav2 plan to its active goal in the same frame, null unless one arrived within Fleet Sync
/// <c>PoseFreshness</c>. Nothing else about the robot is exposed.
/// </summary>
public sealed record StudentRobotPosition(double X, double Y, double Yaw, double? HeadYaw, bool Stale, DateTimeOffset At,
    string MapKey, IReadOnlyList<FleetPathPoint>? PlannedPath = null)
{
    public bool Equals(StudentRobotPosition? other) =>
        other is not null && X.Equals(other.X) && Y.Equals(other.Y) && Yaw.Equals(other.Yaw) &&
        Nullable.Equals(HeadYaw, other.HeadYaw) && Stale == other.Stale && At.Equals(other.At) &&
        MapKey == other.MapKey &&
        (PlannedPath is null ? other.PlannedPath is null : other.PlannedPath is not null && PlannedPath.SequenceEqual(other.PlannedPath));

    public override int GetHashCode() => HashCode.Combine(X, Y, Yaw, HeadYaw, Stale, At, MapKey, PlannedPath?.Count);
}
