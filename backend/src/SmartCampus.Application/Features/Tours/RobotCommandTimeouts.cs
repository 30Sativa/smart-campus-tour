using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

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

    /// <summary>The caller holds the Tour root lock and the command's update lock.</summary>
    public static void Apply(ITourManagementRepository repository, Tour tour, RobotCommand command, RobotCommandTimeout timeout,
        bool telemetryFresh, DateTimeOffset now)
    {
        var expired = timeout.State == RobotCommandStates.Expired;
        if (expired) command.Expire(now, timeout.Reason);
        else command.MarkUnknown(now, timeout.Reason);
        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = expired ? TourLifecycleEvents.CommandExpired : TourLifecycleEvents.CommandUnknown, OccurredAt = now,
            RobotId = command.RobotId, RouteId = tour.ActiveRouteId, LegId = command.LegId, LegKind = command.LegKind,
            CommandId = command.Id, ReasonCode = timeout.Reason
        });
        if (command.Kind == RobotCommandKinds.GoTo && tour.State == TourRuntime.Running &&
            tour.OperationalStatus == TourRuntime.Normal && tour.CurrentLegId == command.LegId)
            tour.RequireAssistance(!expired ? TourRuntime.CommandUnknown
                : telemetryFresh ? TourRuntime.CommandExpired : TourRuntime.RobotDisconnected, now);
    }
}
