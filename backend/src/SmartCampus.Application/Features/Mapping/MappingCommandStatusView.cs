using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>
/// The session's StartMapping or StopMapping as the robot answered it. <see cref="Status"/> is RobotCommands.State
/// (PENDING, DELIVERED, ACCEPTED, ARRIVED, FAILED, CANCELLED, REJECTED, EXPIRED, UNKNOWN, RECONCILED); ARRIVED is success.
/// <see cref="FailureReason"/> is RobotCommands.ReasonCode, <see cref="UpdatedAt"/> its newest timestamp.
/// </summary>
public sealed record MappingCommandStatusView(Guid Id, string Status, string? FailureReason, DateTimeOffset UpdatedAt)
{
    public static MappingCommandStatusView? Of(IReadOnlyList<RobotCommand> commands, Guid? commandId) =>
        commandId is { } id && commands.FirstOrDefault(c => c.Id == id) is { } command
            ? new(command.Id, command.State, command.ReasonCode,
                new[] { command.IssuedAt, command.DeliveredAt, command.AcceptedAt, command.CompletedAt, command.ResolvedAt }
                    .Where(at => at is not null).Max(at => at!.Value))
            : null;
}
