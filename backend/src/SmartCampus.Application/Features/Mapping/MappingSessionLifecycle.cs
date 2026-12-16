using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>The wire detail of a StartMapping/StopMapping (ADR-0092).</summary>
public sealed record MappingCommandWire(Guid MappingSessionId, string AreaKey, bool Discard);

/// <summary>
/// The rules a mapping session follows once robot commands are involved (ADR-0092), shared by the Technical Staff
/// commands, poll, results and the sweeper. Callers run inside the Tour command transaction.
/// </summary>
public sealed class MappingSessionLifecycle(IMappingSessionRepository sessions, IMappingPreviewStore previews,
    MappingEventQueue events)
{
    public const string ResultSessionMismatchCode = "RESULT_CONFLICT";
    public static readonly TimeSpan UnloadWaitTimeout = TimeSpan.FromSeconds(60);
    /// <summary>A running bridge sends ACCEPTED before its next poll, so this leaves room for a retried result only.</summary>
    public static readonly TimeSpan StartAnswerGrace = TimeSpan.FromSeconds(10);

    /// <summary>
    /// The bridge that received StartMapping is gone without a word: another stream polls and nothing was accepted. Waiting
    /// for LegResultTimeout would only keep the robot "busy" with a command no bridge knows.
    /// </summary>
    public static bool StartLost(RobotCommand command, Guid pollingStream, DateTimeOffset now) =>
        command.Kind == RobotCommandKinds.StartMapping && command.State == RobotCommandStates.Delivered &&
        command.DeliveredStreamId != pollingStream && now > command.DeliveredAt + StartAnswerGrace;

    /// <summary>
    /// "robot map" is up once StartMapping ARRIVED, until a StopMapping of the session got a terminal answer from the robot
    /// (the robot always stops "robot map" then, whatever the outcome). A server timeout proves nothing, so it does not count.
    /// </summary>
    public static bool RobotMapRunning(MappingSession session, IReadOnlyList<RobotCommand> commands) =>
        commands.Any(c => c.Kind == RobotCommandKinds.StartMapping && c.State == RobotCommandStates.Arrived) &&
        !commands.Any(c => c.Kind == RobotCommandKinds.StopMapping &&
            c.State is RobotCommandStates.Arrived or RobotCommandStates.Failed or RobotCommandStates.Cancelled &&
            c.ReasonCode != MappingEndReasons.StopTimeout);

    /// <summary>The robot deployment lock every mapping writer takes first (session, then command rows after it).</summary>
    public Task LockRobotAsync(Guid robotId, CancellationToken ct) => sessions.LockRobotAsync(robotId, ct);

    /// <summary>The robot's open StartMapping/StopMapping, tracked with UPDLOCK; call after <see cref="LockRobotAsync"/>.</summary>
    public async Task<RobotCommand?> LockOpenCommandAsync(Guid robotId, CancellationToken ct) =>
        (await sessions.LockOpenPrimaryCommandsAsync(robotId, ct)).FirstOrDefault(c => RobotCommandKinds.IsMapping(c.Kind));

    public Task<bool> HasOpenCommandAsync(Guid robotId, CancellationToken ct) => sessions.HasOpenMappingCommandAsync(robotId, ct);

    /// <summary>The robot's RUNNING/SAVING session, if any (ADR-0092 decision 2: the robot is MAPPING).</summary>
    public Task<MappingSession?> FindActiveForRobotAsync(Guid robotId, CancellationToken ct) => sessions.FindActiveForRobotAsync(robotId, ct);

    /// <summary>
    /// Rule A2 (ADR-0099): if the robot has a RUNNING mapping session waiting for its auto-unload (StartCommandId == null),
    /// queue StartMapping once the unload LoadMap has closed OR after <see cref="UnloadWaitTimeout"/> (60 s).
    /// Returns true when StartMapping was queued now. Caller holds <see cref="LockRobotAsync"/>.
    /// </summary>
    public async Task<bool> EnsureStartAfterUnloadAsync(Guid robotId, DateTimeOffset now, CancellationToken ct)
    {
        var session = await sessions.LockActiveForRobotAsync(robotId, ct);
        if (session is null || session.State != MappingSessionStates.Running || session.StartCommandId is not null)
            return false;

        await sessions.FlushAsync(ct);
        var openCommands = await sessions.LockOpenPrimaryCommandsAsync(robotId, ct);
        var openUnload = openCommands.FirstOrDefault(c => c.Kind == RobotCommandKinds.LoadMap && c.MapVersionId is null && c.IsOpen);
        if (openUnload is not null)
        {
            if (now - session.StartedAt < UnloadWaitTimeout)
                return false;
            openUnload.CancelSuperseded(now, "UNLOAD_TIMEOUT");
            await sessions.FlushAsync(ct);
        }

        if (openCommands.Any(c => c.IsOpen && c.Id != openUnload?.Id))
            return false;

        var start = RobotCommand.StartMapping(robotId, session.Id, now, session.StartedByUserId);
        sessions.Add(start);
        await sessions.FlushAsync(ct);
        session.StartCommandId = start.Id;
        await sessions.FlushAsync(ct);
        events.SessionUpdated(session.Id, session.State);
        return true;
    }

    public async Task<MappingCommandWire?> WireAsync(RobotCommand command, CancellationToken ct)
    {
        if (command.MappingSessionId is not { } sessionId) return null;
        var session = await sessions.ReadAsync(sessionId, ct);
        if (session is null) return null;
        return new(session.Id, session.AreaKey, command.Kind == RobotCommandKinds.StopMapping && session.StopCommandId != command.Id);
    }

    /// <summary>Cancel (Technical Staff), fail (robot report, timeout, ROBOT_LOST): no map version, robot leaves MAPPING.</summary>
    public async Task CloseAsync(MappingSession session, string state, string reason, string? note, Guid? actorUserId,
        DateTimeOffset now, CancellationToken ct)
    {
        session.Close(state, reason, note, now);
        // An undelivered command of the session never reached the robot: withdraw it instead of sending it.
        foreach (var open in await sessions.LockOpenPrimaryCommandsAsync(session.RobotId, ct))
            if (open.MappingSessionId == session.Id && open.State == RobotCommandStates.Pending)
                open.CancelSuperseded(now, reason);
        await sessions.FlushAsync(ct);
        await EnsureDiscardAsync(session, actorUserId, now, ct);
        previews.Remove(session.Id);
        sessions.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId, RobotId = session.RobotId, EntityType = "MappingSession", EntityId = session.Id.ToString("D"),
            Action = state == MappingSessionStates.Cancelled ? "MAPPING_SESSION_CANCELLED" : "MAPPING_SESSION_FAILED",
            ResultCode = reason, OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { session.AreaKey, reason, note })
        });
        events.SessionUpdated(session.Id, session.State);
    }

    /// <summary>
    /// A closed session whose "robot map" may still run gets one discard StopMapping, queued only when the robot has no
    /// other open command (one open command per robot); a delivered one is answered first and this runs again then.
    /// </summary>
    public async Task EnsureDiscardAsync(MappingSession session, Guid? actorUserId, DateTimeOffset now, CancellationToken ct)
    {
        if (session.IsActive) return;
        var commands = await sessions.ListSessionCommandsAsync(session.Id, ct);
        if (!RobotMapRunning(session, commands)) return;
        if (commands.Any(c => c.Kind == RobotCommandKinds.StopMapping && c.Id != session.StopCommandId && c.IsOpen)) return;
        if ((await sessions.LockOpenPrimaryCommandsAsync(session.RobotId, ct)).Any(c => c.IsOpen)) return;
        sessions.Add(RobotCommand.StopMapping(session.RobotId, session.Id, now, actorUserId));
    }

    /// <summary>
    /// A delivered StartMapping/StopMapping timed out (LegResultTimeout from DeliveredAt, as LoadMap): it closes FAILED and
    /// the session fails with it when it was the session's own step.
    /// </summary>
    public async Task OnTimeoutAsync(RobotCommand command, DateTimeOffset now, CancellationToken ct)
    {
        var reason = command.Kind == RobotCommandKinds.StartMapping ? MappingEndReasons.StartTimeout : MappingEndReasons.StopTimeout;
        command.Finish(RobotCommandStates.Failed, now, reason);
        await AfterCommandClosedAsync(command, reason, now, ct);
    }

    /// <summary>
    /// Closes a <see cref="StartLost"/> start: its session fails with it unless it already ended. The lost bridge may have
    /// started "robot map" before it stopped, so the robot always gets a discard StopMapping (a no-op when none runs).
    /// </summary>
    public async Task OnStartLostAsync(RobotCommand start, DateTimeOffset now, CancellationToken ct)
    {
        start.Finish(RobotCommandStates.Failed, now, MappingEndReasons.StreamChanged);
        await AfterCommandClosedAsync(start, MappingEndReasons.StreamChanged, now, ct);
        await sessions.FlushAsync(ct);
        if (start.MappingSessionId is { } sessionId && (await sessions.LockOpenPrimaryCommandsAsync(start.RobotId, ct)).All(c => !c.IsOpen))
            sessions.Add(RobotCommand.StopMapping(start.RobotId, sessionId, now, null));
    }

    /// <summary>
    /// After the robot reported on a mapping command (its state already moved). <paramref name="packageSha256"/> is the
    /// StopMapping payload, checked against the version received for the session.
    /// </summary>
    public async Task OnResultAsync(RobotCommand command, string? packageSha256, DateTimeOffset now, CancellationToken ct)
    {
        if (command.IsOpen) return; // ACCEPTED: nothing changes for the session.
        if (command.Kind == RobotCommandKinds.StopMapping && command.State == RobotCommandStates.Arrived &&
            command.MappingSessionId is { } sessionId && !string.IsNullOrWhiteSpace(packageSha256))
        {
            var read = await sessions.ReadAsync(sessionId, ct);
            if (read?.ResultMapVersion is { } version && read.StopCommandId == command.Id &&
                !string.Equals(packageSha256.Trim(), Convert.ToHexStringLower(version.PackageSha256), StringComparison.OrdinalIgnoreCase))
                throw new ConflictException("packageSha256 trong kết quả không khớp gói đã nhận của phiên quét.", ResultSessionMismatchCode);
        }
        var reason = command.ReasonCode ?? command.Kind switch
        {
            RobotCommandKinds.StartMapping when command.State == RobotCommandStates.Rejected => MappingEndReasons.StartRejected,
            RobotCommandKinds.StartMapping => MappingEndReasons.LaunchFailed,
            _ when command.State == RobotCommandStates.Rejected => MappingEndReasons.StopRejected,
            _ => "SAVE_FAILED"
        };
        await AfterCommandClosedAsync(command, reason, now, ct);
    }

    private async Task AfterCommandClosedAsync(RobotCommand command, string reason, DateTimeOffset now, CancellationToken ct)
    {
        if (command.MappingSessionId is not { } sessionId || await sessions.LockAsync(sessionId, ct) is not { } session) return;
        var succeeded = command.State == RobotCommandStates.Arrived;
        var ownStep = command.Kind == RobotCommandKinds.StartMapping
            ? session.State == MappingSessionStates.Running
            : session.State == MappingSessionStates.Saving && session.StopCommandId == command.Id;
        if (session.IsActive && ownStep && !succeeded)
        {
            await sessions.FlushAsync(ct);
            await CloseAsync(session, MappingSessionStates.Failed, reason, null, null, now, ct);
            return;
        }
        if (session.IsActive)
        {
            // StartMapping ARRIVED: the robot is scanning; StopMapping ARRIVED before its package: the sweeper waits for it.
            events.SessionUpdated(session.Id, session.State);
            return;
        }
        await sessions.FlushAsync(ct);
        // The robot moved to its new version: planned at the start (Rule A1) or taken at the save (ADR-0101).
        if (session.State == MappingSessionStates.Completed && session.ResultMapVersionId is { } resultId
            && await sessions.ReadAsync(session.Id, ct) is var read
            && (session.ReassignRobotAfterSave || read?.Robot?.AssignedMapVersionId == resultId))
        {
            if ((await sessions.LockOpenPrimaryCommandsAsync(session.RobotId, ct)).All(c => !c.IsOpen))
            {
                if (read?.ResultMapVersion is { } resultVersion && read.Robot?.AssignedMapVersionId == resultVersion.Id)
                    sessions.Add(RobotCommand.LoadMap(session.RobotId, resultVersion.Id, resultVersion.MapKey,
                        resultVersion.FrameId, resultVersion.PackageSha256, now, session.StartedByUserId));
            }
            events.SessionUpdated(session.Id, session.State);
            return;
        }
        // Closed while the robot worked (Hủy during start, ROBOT_LOST...): stop a "robot map" that came up anyway.
        await EnsureDiscardAsync(session, null, now, ct);
        events.SessionUpdated(session.Id, session.State);
    }
}
