using MediatR;

namespace SmartCampus.Application.Features.FleetHead.Commands.SendHeadCommand;

public sealed record SendHeadCommandResult(long Seq, string RobotCode, DateTimeOffset IssuedAt);
