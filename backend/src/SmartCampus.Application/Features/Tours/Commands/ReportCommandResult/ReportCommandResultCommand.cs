using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Commands.ReportCommandResult;

/// <summary>Optional payload reported by the robot on LoadMap ARRIVED (ADR-0090).</summary>
/// <summary>NavRunning: nav runs after the load (restarted) or was left off; robots before it sent the same value as NavUp.</summary>
public sealed record MapLoadResultPayload(Guid? MapVersionId, string? PackageSha256, string? MapKey, string? FrameId, bool? NavRunning);

/// <summary>One result of docs/contracts/fleet-commands/v1; <paramref name="RobotCode"/> comes from robot authentication.</summary>
public sealed record ReportCommandResultCommand(string RobotCode, Guid CommandId, Guid? LegId, Guid StreamId, string Phase,
    string? Outcome, string? Reason, DateTimeOffset ReportedAt, MapLoadResultPayload? MapLoad = null) : ITourMutationCommand<CommandResultAck>;

public sealed record CommandResultAck(bool Accepted, bool Duplicate, string CommandState);

public static class CommandResultPhases
{
    public const string Accepted = "ACCEPTED";
    public const string Rejected = "REJECTED";
    public const string Terminal = "TERMINAL";
}
