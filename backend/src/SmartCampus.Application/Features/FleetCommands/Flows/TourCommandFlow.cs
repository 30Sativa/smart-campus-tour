using System.Globalization;
using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands.Flows;

/// <summary>
/// GoTo and Cancel of a Tour's leg (ADR-0042 §1, §3), under the Tour root lock. Unlike the other families a command that
/// was delivered and lost becomes UNKNOWN, the Tour then needs assistance, and every step leaves a TourEvent, which is also
/// what an exact repeat of a result is compared with.
/// </summary>
public sealed class TourCommandFlow(ITourManagementRepository tours, IRobotCommandRepository robotCommands,
    IRegistrationRepository registrations, IRouteRevisionRepository revisions, ITourVoteRepository votes,
    RobotLegEvidenceRecorder legEvidence, IFleetTelemetryStore telemetry, FleetCommandSettings settings, TimeProvider clock)
    : IRobotMovementFlow
{
    /// <summary>
    /// A Cancel goes first and is always delivered; a GoTo needs <c>FleetCommands:Enabled</c>, and a new GoTo also a healthy
    /// Tour, a dispatchable robot and a robot still reporting ready. The flag only stops movement: with it off the timeouts
    /// and Cancel delivery still run, so turning it off never strands a Cancel.
    /// </summary>
    public async Task<RobotCommandPollResult?> PollAsync(Robot robot, FleetTelemetryReport report, DateTimeOffset now, CancellationToken ct)
    {
        if (await robotCommands.FindOpenTourIdAsync(robot.Id, ct) is not { } tourId) return null;
        var tour = await registrations.LockTourAsync(tourId, ct) ?? throw TourNotFound();
        if (await robotCommands.LockOpenTourGoToAsync(tourId, ct) is not { } goTo) return null;
        var cancel = await robotCommands.LockOpenCancelOfAsync(goTo.Id, ct);

        foreach (var command in new[] { goTo, cancel })
            if (command is not null && RobotCommandTimeouts.Decide(command, report.StreamId, now, settings) is { } timeout)
                TimeOut(tour, command, timeout, telemetryFresh: true, now);

        if (cancel is { IsOpen: true })
            return new(Deliver(tour, cancel, report.StreamId, now));
        if (!goTo.IsOpen || goTo.State == RobotCommandStates.Unknown || !settings.Enabled) return new(null);
        if (goTo.State == RobotCommandStates.Pending && !(CanSendMovement(tour, robot) && RobotReadiness.CanTake(report, goTo))) return new(null);
        return new(Deliver(tour, goTo, report.StreamId, now));
    }

    /// <summary>
    /// Only a result for the Tour's current leg moves the Tour; any other is recorded and changes nothing. Accepted whatever
    /// <c>FleetCommands:Enabled</c> says: what the robot reports it did is never refused.
    /// </summary>
    public async Task<CommandResultAck> ReportAsync(RobotCommand known, ReportCommandResultCommand result, CancellationToken ct)
    {
        var tour = await registrations.LockTourAsync(known.TourId!.Value, ct) ?? throw TourNotFound();
        var command = await robotCommands.LockAsync(known.Id, ct) ?? throw RobotCommandResults.NotFound();

        if (result.LegId is null || command.LegId != result.LegId)
            throw new ConflictException("Kết quả không thuộc chặng của lệnh.", "RESULT_CONFLICT");
        if (command.DeliveredStreamId is null)
            throw RobotCommandResults.NotAllowed();
        if (command.DeliveredStreamId != result.StreamId)
            throw new ConflictException("Kết quả không đến từ stream đã nhận lệnh.", "RESULT_STREAM_MISMATCH");

        var eventType = EventType(result.Phase);
        var content = Content(result);
        if (await tours.FindCommandEventAsync(command.Id, eventType, ct) is { } recorded)
            return Stored(recorded) == content ? RobotCommandResults.Duplicate(command)
                : throw new ConflictException("Phase này đã được ghi với nội dung khác.", "RESULT_CONFLICT");

        var now = clock.GetUtcNow();
        var wasUnknown = command.State == RobotCommandStates.Unknown;
        RobotCommandResults.Apply(command, result, now);
        // ADR-0098: every TOUR leg that arrives is cumulative evidence for its route leg; it only records, never decides.
        if (command.Kind == RobotCommandKinds.GoTo && command.State == RobotCommandStates.Arrived)
            await legEvidence.RecordTourArrivalAsync(tour, command, result.ArrivedPose, now, ct);
        var current = command.Kind == RobotCommandKinds.GoTo && !wasUnknown && IsCurrentLeg(tour, command);
        tours.AddEvent(EventOf(tour, command, eventType, now, result.Reason,
            JsonSerializer.Serialize(new { result = content, applied = current })));
        // An open Cancel on a running Tour's current leg is the Operator's pause (End Early leaves the Tour CANCELLED).
        var pauseRequested = false;
        if (command.Kind == RobotCommandKinds.GoTo && !command.IsOpen &&
            await robotCommands.LockOpenCancelOfAsync(command.Id, ct) is { } cancel)
        {
            cancel.CloseCancel(now);
            pauseRequested = true;
        }
        if (current) await ApplyToTourAsync(tour, command, pauseRequested, now, ct);
        return RobotCommandResults.Recorded(command);
    }

    public async Task<bool> SweepAsync(RobotCommand known, CancellationToken ct)
    {
        if (known.TourId is not { } tourId || await registrations.LockTourAsync(tourId, ct) is not { } tour) return false;
        if (await robotCommands.LockAsync(known.Id, ct) is not { } command) return false;

        var now = clock.GetUtcNow();
        var snapshot = RobotTelemetry.Latest(telemetry, await revisions.GetRobotCodeAsync(command.RobotId, ct));
        if (RobotCommandTimeouts.Decide(command, snapshot?.Report.StreamId, now, settings) is not { } timeout) return false;
        TimeOut(tour, command, timeout, telemetryFresh: snapshot is not null && now - snapshot.ReceivedAt <= settings.MaxTelemetryAge, now);
        return true;
    }

    private void TimeOut(Tour tour, RobotCommand command, RobotCommandTimeout timeout, bool telemetryFresh, DateTimeOffset now)
    {
        var expired = timeout.State == RobotCommandStates.Expired;
        if (expired) command.Expire(now, timeout.Reason);
        else command.MarkUnknown(now, timeout.Reason);
        tours.AddEvent(EventOf(tour, command, expired ? TourLifecycleEvents.CommandExpired : TourLifecycleEvents.CommandUnknown, now, timeout.Reason));
        if (command.Kind == RobotCommandKinds.GoTo && IsCurrentLeg(tour, command))
            tour.RequireAssistance(!expired ? TourRuntime.CommandUnknown
                : telemetryFresh ? TourRuntime.CommandExpired : TourRuntime.RobotDisconnected, now);
    }

    private RobotCommand Deliver(Tour tour, RobotCommand command, Guid streamId, DateTimeOffset now)
    {
        if (command.State != RobotCommandStates.Pending) return command;
        command.Deliver(streamId, now);
        tours.AddEvent(EventOf(tour, command, TourLifecycleEvents.CommandDelivered, now, null));
        return command;
    }

    private async Task ApplyToTourAsync(Tour tour, RobotCommand command, bool pauseRequested, DateTimeOffset now, CancellationToken ct)
    {
        // The leg ended without arriving while the Operator asked it to stop: the robot is stopped on purpose.
        if (pauseRequested && command.State is RobotCommandStates.Cancelled or RobotCommandStates.Failed or RobotCommandStates.Rejected)
        {
            tour.Pause(now);
            tours.AddEvent(EventOf(tour, command, TourLifecycleEvents.Paused, now, command.ReasonCode));
        }
        else if (command.State == RobotCommandStates.Rejected)
            tour.RequireAssistance(TourRuntime.CommandRejected, now);
        else if (command.State == RobotCommandStates.Arrived)
            await TourLegArrival.ApplyAsync(tours, revisions, votes, tour, command, null, now, ct);
        // A CANCELLED nobody asked for during a running leg needs the Operator like a failure does.
        else if (command.State is RobotCommandStates.Failed or RobotCommandStates.Cancelled)
            tour.RequireAssistance(TourRuntime.NavigationFailed, now);
    }

    private static bool IsCurrentLeg(Tour tour, RobotCommand command) => tour.State == TourRuntime.Running &&
        tour.OperationalStatus == TourRuntime.Normal && tour.CurrentLegId == command.LegId;

    private static bool CanSendMovement(Tour tour, Robot robot) => tour.State == TourRuntime.Running &&
        tour.OperationalStatus == TourRuntime.Normal && robot.IsDispatchEnabled && !robot.NeedsInspection;

    private static TourEvent EventOf(Tour tour, RobotCommand command, string type, DateTimeOffset now, string? reason, string? data = null) => new()
    {
        TourId = tour.Id, EventType = type, OccurredAt = now, RobotId = command.RobotId, RouteId = tour.ActiveRouteId,
        LegId = command.LegId, LegKind = command.LegKind, CommandId = command.Id, ReasonCode = reason, DataJson = data
    };

    private static NotFoundException TourNotFound() => new("Không tìm thấy Tour của lệnh.");

    private static string EventType(string phase) => phase switch
    {
        CommandResultPhases.Accepted => TourLifecycleEvents.LegAccepted,
        CommandResultPhases.Rejected => TourLifecycleEvents.LegRejected,
        _ => TourLifecycleEvents.LegTerminal
    };

    private static string Content(ReportCommandResultCommand result) => string.Join('|', result.Phase, result.Outcome, result.Reason,
        result.ReportedAt.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture));

    private static string? Stored(TourEvent recorded)
    {
        using var json = JsonDocument.Parse(recorded.DataJson!);
        return json.RootElement.GetProperty("result").GetString();
    }
}
