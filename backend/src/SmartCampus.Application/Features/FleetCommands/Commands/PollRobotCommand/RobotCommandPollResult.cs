using SmartCampus.Application.Features.Mapping;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;

/// <param name="Mapping">Set for StartMapping/StopMapping (ADR-0092).</param>
public sealed record RobotCommandPollResult(RobotCommand? Command, MappingCommandWire? Mapping = null);
