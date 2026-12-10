using MediatR;

namespace SmartCampus.Application.Features.FleetCamera.Commands.SendHeadsetCommand;

/// <summary>The queued press: the robot receives it with its next camera poll, if that comes before <see cref="ExpiresAt"/>.</summary>
public sealed record SendHeadsetCommandResult(string RobotCode, Guid CommandId, string Action, DateTimeOffset ExpiresAt);
