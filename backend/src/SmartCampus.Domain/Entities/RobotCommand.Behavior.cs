namespace SmartCampus.Domain.Entities;

public partial class RobotCommand
{
    public const string LegEndedReason = "LEG_ENDED";

    public static RobotCommand GoTo(Guid robotId, Guid tourId, Guid legId, string legKind, Guid? stopId, string mapKey, string frameId,
        decimal x, decimal y, decimal yaw, DateTimeOffset issuedAt, DateTimeOffset acceptBy, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = robotId, Purpose = RobotCommandPurposes.Tour, TourId = tourId, LegId = legId, LegKind = legKind, Kind = RobotCommandKinds.GoTo,
            RouteRevisionStopId = stopId, MapKey = mapKey, FrameId = frameId, X = x, Y = y, Yaw = yaw,
            IssuedAt = issuedAt, AcceptBy = acceptBy, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    /// <summary>A request to stop <paramref name="goTo"/>. A Cancel has no target and no AcceptBy, so undelivered it stays deliverable.</summary>
    public static RobotCommand CancelOf(RobotCommand goTo, DateTimeOffset issuedAt, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = goTo.RobotId, Purpose = RobotCommandPurposes.Tour, TourId = goTo.TourId, LegId = goTo.LegId, LegKind = goTo.LegKind,
            Kind = RobotCommandKinds.Cancel, TargetCommandId = goTo.Id, IssuedAt = issuedAt, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    /// <summary>
    /// ADR-0090: tells a robot to self-load its assigned map package (or unload and stop nav when <paramref name="mapVersionId"/> is null).
    /// </summary>
    public static RobotCommand LoadMap(Guid robotId, Guid? mapVersionId, string? mapKey, string? frameId,
        byte[]? packageSha256, DateTimeOffset issuedAt, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = robotId, Purpose = RobotCommandPurposes.LoadMap,
            Kind = RobotCommandKinds.LoadMap, MapVersionId = mapVersionId, MapKey = mapKey,
            FrameId = frameId, PackageSha256 = packageSha256, IssuedAt = issuedAt, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    /// <summary>ADR-0092: starts "robot map" for <paramref name="mappingSessionId"/>; no Tour, leg or target.</summary>
    public static RobotCommand StartMapping(Guid robotId, Guid mappingSessionId, DateTimeOffset issuedAt, Guid? issuedByUserId) =>
        Mapping(RobotCommandKinds.StartMapping, robotId, mappingSessionId, issuedAt, issuedByUserId);

    /// <summary>
    /// ADR-0092: save first, stop after. The same kind also discards a cancelled or failed session: the wire's discard flag
    /// is true for every StopMapping that is not the session's <see cref="MappingSession.StopCommandId"/>.
    /// </summary>
    public static RobotCommand StopMapping(Guid robotId, Guid mappingSessionId, DateTimeOffset issuedAt, Guid? issuedByUserId) =>
        Mapping(RobotCommandKinds.StopMapping, robotId, mappingSessionId, issuedAt, issuedByUserId);

    private static RobotCommand Mapping(string kind, Guid robotId, Guid mappingSessionId, DateTimeOffset issuedAt, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = robotId, Purpose = RobotCommandPurposes.Mapping, Kind = kind,
            MappingSessionId = mappingSessionId, IssuedAt = issuedAt, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    public static RobotCommand StartNav(Guid robotId, DateTimeOffset issuedAt, Guid? issuedByUserId) =>
        Nav(RobotCommandKinds.StartNav, robotId, issuedAt, issuedByUserId);

    public static RobotCommand StopNav(Guid robotId, DateTimeOffset issuedAt, Guid? issuedByUserId) =>
        Nav(RobotCommandKinds.StopNav, robotId, issuedAt, issuedByUserId);

    /// <summary>Publishes /initialpose (PoseWithCovarianceStamped) on the robot's assigned map while navigation is running.</summary>
    public static RobotCommand SetInitialPose(Guid robotId, string mapKey, string frameId,
        decimal x, decimal y, decimal yaw, DateTimeOffset issuedAt, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = robotId, Purpose = RobotCommandPurposes.Nav, Kind = RobotCommandKinds.SetInitialPose,
            MapKey = mapKey, FrameId = frameId, X = x, Y = y, Yaw = yaw,
            IssuedAt = issuedAt, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    private static RobotCommand Nav(string kind, Guid robotId, DateTimeOffset issuedAt, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = robotId, Purpose = RobotCommandPurposes.Nav, Kind = kind,
            IssuedAt = issuedAt, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    public static RobotCommand PoiCheckGoTo(Guid robotId, string mapKey, string frameId, decimal x, decimal y, decimal yaw,
        DateTimeOffset issuedAt, DateTimeOffset acceptBy, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = robotId, Purpose = RobotCommandPurposes.PoiCheck, Kind = RobotCommandKinds.GoTo,
            MapKey = mapKey, FrameId = frameId, X = x, Y = y, Yaw = yaw,
            IssuedAt = issuedAt, AcceptBy = acceptBy, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    public static RobotCommand CancelOfPoiCheck(RobotCommand goTo, DateTimeOffset issuedAt, Guid? issuedByUserId)
    {
        var command = new RobotCommand
        {
            Id = Guid.NewGuid(), RobotId = goTo.RobotId, Purpose = RobotCommandPurposes.PoiCheck,
            Kind = RobotCommandKinds.Cancel, TargetCommandId = goTo.Id, IssuedAt = issuedAt, IssuedByUserId = issuedByUserId
        };
        command.MoveTo(RobotCommandStates.Pending);
        return command;
    }

    /// <summary>Cancels a still-open LoadMap (or an undelivered mapping command) that a newer request supersedes.</summary>
    public void CancelSuperseded(DateTimeOffset at, string reason = "SUPERSEDED")
    {
        CompletedAt = at;
        ReasonCode = reason;
        MoveTo(RobotCommandStates.Cancelled);
    }

    public void Deliver(Guid streamId, DateTimeOffset at)
    {
        DeliveredStreamId = streamId;
        DeliveredAt = at;
        MoveTo(RobotCommandStates.Delivered);
    }

    /// <summary>
    /// ADR-0094 update 2026-12-20: a StartNav/StopNav whose bridge restarted before it answered goes to the bridge's new
    /// stream. State and DeliveredAt stay, so the answer window does not restart and the command still closes on time.
    /// </summary>
    public void Redeliver(Guid streamId) => DeliveredStreamId = streamId;

    public void Accept(DateTimeOffset at)
    {
        AcceptedAt = at;
        MoveTo(RobotCommandStates.Accepted);
    }

    public void Reject(DateTimeOffset at, string? reason)
    {
        CompletedAt = at;
        ReasonCode = reason;
        MoveTo(RobotCommandStates.Rejected);
    }

    /// <summary>The real end of the leg: <paramref name="outcome"/> is ARRIVED, FAILED or CANCELLED.</summary>
    public void Finish(string outcome, DateTimeOffset at, string? reason)
    {
        CompletedAt = at;
        ReasonCode = reason;
        MoveTo(outcome);
    }

    /// <summary>Only a PENDING command expires: this state proves the robot never received it.</summary>
    public void Expire(DateTimeOffset at, string reason)
    {
        CompletedAt = at;
        ReasonCode = reason;
        MoveTo(RobotCommandStates.Expired);
    }

    /// <summary>The robot may have started. An UNKNOWN GoTo stays open and blocks the robot.</summary>
    public void MarkUnknown(DateTimeOffset at, string reason)
    {
        CompletedAt = at;
        ReasonCode = reason;
        MoveTo(RobotCommandStates.Unknown);
    }

    /// <summary>Closes an UNKNOWN GoTo without inventing an outcome.</summary>
    public void Reconcile(Guid userId, string note, DateTimeOffset at)
    {
        ResolvedByUserId = userId;
        ResolvedAt = at;
        ResolutionNote = note;
        MoveTo(RobotCommandStates.Reconciled);
    }

    /// <summary>
    /// A Cancel whose GoTo has closed has nothing left to do. The table keeps an ACCEPTED Cancel open, so without this the
    /// robot could never be released. A delivered Cancel has no state that says "moot"; UNKNOWN closes it with this reason.
    /// </summary>
    public void CloseCancel(DateTimeOffset at)
    {
        if (State == RobotCommandStates.Pending) Expire(at, LegEndedReason);
        else MarkUnknown(at, LegEndedReason);
    }

    /// <summary>The only writer of State, IsOpen and Outcome, so the three cannot disagree with the table's CHECKs.</summary>
    private void MoveTo(string state)
    {
        State = state;
        IsOpen = state is RobotCommandStates.Pending or RobotCommandStates.Delivered or RobotCommandStates.Accepted ||
            (state == RobotCommandStates.Unknown && Kind == RobotCommandKinds.GoTo);
        Outcome = state is RobotCommandStates.Arrived or RobotCommandStates.Failed or RobotCommandStates.Cancelled ? state : null;
    }
}
