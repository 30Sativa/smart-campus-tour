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
/// <see cref="At"/> is when the robot captured the pose. Nothing else about the robot is exposed.
/// </summary>
public sealed record StudentRobotPosition(double X, double Y, double Yaw, double? HeadYaw, bool Stale, DateTimeOffset At,
    string MapKey);
