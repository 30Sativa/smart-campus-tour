using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;

/// <summary>The robot asks for its current command; <paramref name="RobotCode"/> comes from robot authentication.</summary>
public sealed record PollRobotCommandCommand(string RobotCode, Guid StreamId) : ITourMutationCommand<RobotCommandPollResult>;
