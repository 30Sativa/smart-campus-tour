using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>The result rules of docs/contracts/fleet-commands/v1 that every command family shares.</summary>
internal static class RobotCommandResults
{
    public static NotFoundException NotFound() => new("Không tìm thấy lệnh của robot này.", "COMMAND_NOT_FOUND");

    public static ConflictException NotAllowed() => new("Trạng thái lệnh không cho phép kết quả này.", "RESULT_PHASE_NOT_ALLOWED");

    public static CommandResultAck Recorded(RobotCommand command) => new(true, false, command.State);

    public static CommandResultAck Duplicate(RobotCommand command) => new(true, true, command.State);

    /// <summary>
    /// The checks of a command outside a Tour: no LegId, delivered, on the receiving stream. Returns the acknowledgement of
    /// an exact repeat; without a TourEvent to compare with, that is judged from the command's own state and reason.
    /// </summary>
    public static CommandResultAck? CheckOutsideTour(RobotCommand command, ReportCommandResultCommand result)
    {
        if (result.LegId is not null)
            throw new ConflictException($"Lệnh {command.Kind} không có LegId.", "RESULT_CONFLICT");
        if (command.DeliveredStreamId is null)
            throw NotAllowed();
        // ADR-0094 update 2026-12-20: a StartNav/StopNav may be redelivered to a newer stream while the bridge that took
        // it first still answers on its own (rotated) stream. Its answer is a fact about this robot's Nav2, so any stream
        // of the robot may give it; the first TERMINAL still wins and a different second one is RESULT_CONFLICT.
        if (command.DeliveredStreamId != result.StreamId && !RobotCommandKinds.IsNav(command.Kind))
            throw new ConflictException("Kết quả không đến từ stream đã nhận lệnh.", "RESULT_STREAM_MISMATCH");

        var repeats = (result.Phase, command.State) switch
        {
            (CommandResultPhases.Accepted, RobotCommandStates.Accepted) => true,
            (CommandResultPhases.Rejected, RobotCommandStates.Rejected) => command.ReasonCode == result.Reason,
            (CommandResultPhases.Terminal, RobotCommandStates.Arrived or RobotCommandStates.Failed or RobotCommandStates.Cancelled) =>
                command.State == result.Outcome && command.ReasonCode == result.Reason,
            _ => (bool?)null
        };
        return repeats switch
        {
            null => null,
            true => Duplicate(command),
            false => throw new ConflictException("Phase này đã được ghi với nội dung khác.", "RESULT_CONFLICT")
        };
    }

    /// <summary>Moves the command as the robot reported, or refuses a phase its state does not allow. A Cancel has no terminal result.</summary>
    public static void Apply(RobotCommand command, ReportCommandResultCommand result, DateTimeOffset now)
    {
        switch (result.Phase, command.State)
        {
            case (CommandResultPhases.Accepted, RobotCommandStates.Delivered):
                command.Accept(now);
                break;
            case (CommandResultPhases.Accepted, RobotCommandStates.Unknown):
                break; // A late ACCEPTED is recorded; the command stays UNKNOWN.
            case (CommandResultPhases.Rejected, RobotCommandStates.Delivered):
                command.Reject(now, result.Reason);
                break;
            case (CommandResultPhases.Terminal, RobotCommandStates.Delivered or RobotCommandStates.Accepted or RobotCommandStates.Unknown)
                when command.Kind != RobotCommandKinds.Cancel:
                command.Finish(result.Outcome!, now, result.Reason);
                break;
            default:
                throw NotAllowed();
        }
    }
}
