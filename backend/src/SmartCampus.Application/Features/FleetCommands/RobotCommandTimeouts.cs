using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetCommands;

/// <summary>The sweeper rules of ADR-0042 §3, on server time. Poll applies the same stream rule.</summary>
public static class RobotCommandTimeouts
{
    public const string StreamChanged = "STREAM_CHANGED";
    public const string LoadTimeout = "LOAD_TIMEOUT";
    public const string StartTimeout = "START_TIMEOUT";
    public const string StopTimeout = "STOP_TIMEOUT";
    public const string NavTimeout = "NAV_TIMEOUT";
    public const string NavStopTimeout = "NAV_STOP_TIMEOUT";
    public const string InitialPoseTimeout = "INITIAL_POSE_TIMEOUT";
    /// <summary>The robot did not poll Fleet Commands for <see cref="DisconnectedAfter"/> while a route test leg was delivered.</summary>
    public const string RobotDisconnected = "ROBOT_DISCONNECTED";
    /// <summary>How long a robot with a delivered route test leg may go without polling before the run stops (18/12/2026).</summary>
    public static readonly TimeSpan DisconnectedAfter = TimeSpan.FromSeconds(30);

    /// <param name="currentStream">The robot's current Fleet Sync stream; null when this process has no telemetry, which proves nothing.</param>
    public static RobotCommandTimeout? Decide(RobotCommand command, Guid? currentStream, DateTimeOffset now, FleetCommandSettings settings)
    {
        // ADR-0090: LoadMap is not a Tour leg; it never becomes UNKNOWN or triggers Tour NEEDS_ASSISTANCE.
        // A PENDING LoadMap waits for the robot without a clock: it may be assigned before the MiniPC ever connects, or
        // while it awaits its map; only a newer assignment cancels it. Once delivered, past LegResultTimeout counted
        // from DeliveredAt it closes as FAILED with LOAD_TIMEOUT.
        // ADR-0092: StartMapping/StopMapping follow the same rule (START_TIMEOUT/STOP_TIMEOUT); an undelivered one is the
        // mapping sweeper's (ROBOT_LOST), never a stream rule.
        if (RobotCommandKinds.IsNavGroup(command.Kind))
        {
            var timeoutReason = command.Kind switch
            {
                RobotCommandKinds.StartNav => NavTimeout,
                RobotCommandKinds.SetInitialPose => InitialPoseTimeout,
                _ => NavStopTimeout
            };
            if (command.State == RobotCommandStates.Pending && now > command.IssuedAt + settings.NavCommandTimeout)
                return new(RobotCommandStates.Expired, timeoutReason);
            // ADR-0094 update 2026-12-16: the robot itself waits NavStartTimeout for Nav2 before it answers.
            var answerWindow = command.Kind == RobotCommandKinds.StartNav
                ? settings.NavStartTimeout + settings.NavCommandTimeout : settings.NavCommandTimeout;
            if (command.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted &&
                now > (command.DeliveredAt ?? command.IssuedAt) + answerWindow)
                return new(RobotCommandStates.Failed, timeoutReason);
            return null;
        }

        if (command.Kind == RobotCommandKinds.LoadMap || RobotCommandKinds.IsMapping(command.Kind))
        {
            if (command.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted)
            {
                var startedAt = command.DeliveredAt ?? command.IssuedAt;
                if (now > startedAt + settings.LegResultTimeout)
                    return new(RobotCommandStates.Failed, command.Kind switch
                    {
                        RobotCommandKinds.StartMapping => StartTimeout,
                        RobotCommandKinds.StopMapping => StopTimeout,
                        _ => LoadTimeout
                    });
            }
            return null;
        }

        var isGoTo = command.Kind == RobotCommandKinds.GoTo;
        if (command.State == RobotCommandStates.Pending)
            return isGoTo && now > command.AcceptBy ? new(RobotCommandStates.Expired, "EXPIRED") : null;
        if (command.State is not (RobotCommandStates.Delivered or RobotCommandStates.Accepted))
            return null;
        // ADR-0042: an accepted Cancel has nothing left to report; it closes with its GoTo.
        if (!isGoTo && command.State == RobotCommandStates.Accepted)
            return null;
        if (currentStream is { } stream && stream != command.DeliveredStreamId)
            return new(RobotCommandStates.Unknown, StreamChanged);
        if (isGoTo && command.State == RobotCommandStates.Delivered && now > command.AcceptBy)
            return new(RobotCommandStates.Unknown, "ACK_TIMEOUT");
        if (isGoTo && command.State == RobotCommandStates.Accepted && now > command.AcceptedAt + settings.LegResultTimeout)
            return new(RobotCommandStates.Unknown, "LEG_RESULT_TIMEOUT");
        return null;
    }

    /// <summary>
    /// A delivered or accepted ROUTE_TEST GoTo whose robot has not polled for <see cref="DisconnectedAfter"/>. A robot this API
    /// instance has not seen poll since it started (null) proves nothing; the leg timeout still covers it.
    /// </summary>
    public static RobotCommandTimeout? Disconnected(RobotCommand command, DateTimeOffset? lastPollAt, DateTimeOffset now) =>
        command.Purpose == RobotCommandPurposes.RouteTest && command.Kind == RobotCommandKinds.GoTo &&
        command.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted &&
        lastPollAt is { } polled && now - polled > DisconnectedAfter
            ? new RobotCommandTimeout(RobotCommandStates.Failed, RobotDisconnected)
            : null;
}
