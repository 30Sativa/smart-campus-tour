using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>
/// The poll's <c>data.command</c> for each kind (docs/contracts/fleet-commands/v1). Public so the contract test serializes
/// exactly what the poll sends and compares it with the shared fixtures the robot bridge also parses.
/// </summary>
public static class FleetCommandWire
{
    public static object For(RobotCommand command, MappingCommandWire? mapping, FleetCommandSettings settings) => command.Kind switch
    {
        RobotCommandKinds.StartMapping => new FleetStartMappingCommand(command.Id, command.Kind, mapping!.MappingSessionId, mapping.AreaKey,
            command.IssuedAt),
        RobotCommandKinds.StopMapping => new FleetStopMappingCommand(command.Id, command.Kind, mapping!.MappingSessionId, mapping.AreaKey,
            mapping.Discard, command.IssuedAt),
        RobotCommandKinds.StartNav => new FleetNavCommand(command.Id, command.Kind, command.IssuedAt, (int)settings.NavStartTimeout.TotalSeconds),
        RobotCommandKinds.StopNav => new FleetNavCommand(command.Id, command.Kind, command.IssuedAt),
        RobotCommandKinds.SetInitialPose => new FleetSetInitialPoseCommand(command.Id, command.Kind, command.MapKey!, command.FrameId!,
            (double)command.X!.Value, (double)command.Y!.Value, (double)command.Yaw!.Value, command.IssuedAt),
        RobotCommandKinds.GoTo => new FleetGoToCommand(command.Id, command.Kind, command.LegId, command.MapKey!, command.FrameId!, (double)command.X!.Value,
            (double)command.Y!.Value, (double)command.Yaw!.Value, command.RouteRevisionStopId, command.IssuedAt, command.AcceptBy!.Value),
        RobotCommandKinds.LoadMap => new FleetLoadMapCommand(command.Id, command.Kind, command.MapVersionId, command.MapKey, command.FrameId,
            command.PackageSha256 is { } sha ? Convert.ToHexStringLower(sha) : null, command.IssuedAt),
        _ => new FleetCancelCommand(command.Id, command.Kind, command.LegId,
            command.Purpose == RobotCommandPurposes.Tour ? null : command.TargetCommandId, command.IssuedAt)
    };
}
