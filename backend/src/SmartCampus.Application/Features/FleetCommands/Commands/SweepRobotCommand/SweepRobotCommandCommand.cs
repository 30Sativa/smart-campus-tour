using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetCommands.Commands.SweepRobotCommand;

/// <summary>One transition in its own transaction. Safe to rerun and to run from two sweepers at once: the rule is decided under the locks.</summary>
public sealed record SweepRobotCommandCommand(Guid CommandId) : ITourMutationCommand<bool>;
