using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;

/// <summary>One result of docs/contracts/fleet-commands/v1; <paramref name="RobotCode"/> comes from robot authentication.</summary>
public sealed record ReportCommandResultCommand(string RobotCode, Guid CommandId, Guid? LegId, Guid StreamId, string Phase,
    string? Outcome, string? Reason, DateTimeOffset ReportedAt, MapLoadResultPayload? MapLoad = null, CommandArrivedPose? ArrivedPose = null) : ITourMutationCommand<CommandResultAck>;
