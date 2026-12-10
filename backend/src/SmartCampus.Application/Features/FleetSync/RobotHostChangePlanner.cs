using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetSync;

public static class RobotHostChangePlanner
{
    public static RobotHostChangePlan Plan(
        Robot reportingRobot,
        IReadOnlyList<Robot> otherRobotsWithSameHost,
        NormalizedRobotHostIdentity reported,
        DateTimeOffset now,
        string source)
    {
        var hostIdChanged = reported.HostId is not null
            && !string.Equals(reportingRobot.LastHostId, reported.HostId, StringComparison.OrdinalIgnoreCase);
        var newHostId = reported.HostId ?? reportingRobot.LastHostId;
        var newHostname = hostIdChanged
            ? reported.Hostname
            : reported.Hostname ?? reportingRobot.LastHostname;
        var hostnameChanged = !string.Equals(reportingRobot.LastHostname, newHostname, StringComparison.Ordinal);
        var clearingMoved = reported.HostId is not null && reportingRobot.HostMovedToRobotId is not null;
        var firstSeen = reportingRobot.HostSeenAt is null;
        var audits = new List<AuditLog>();
        var movedUpdates = new List<RobotHostMoveUpdate>();

        if (reported.HostId is not null)
        {
            var hostChanged = hostIdChanged || clearingMoved;

            if (hostChanged)
            {
                audits.Add(new AuditLog
                {
                    ActorUserId = null,
                    RobotId = reportingRobot.Id,
                    Action = IFleetRobotHostTracker.HostChangedAuditAction,
                    EntityType = "Robot",
                    EntityId = reportingRobot.Id.ToString("D"),
                    ResultCode = "SUCCESS",
                    DataJson = JsonSerializer.Serialize(new
                    {
                        robotCode = reportingRobot.RobotCode,
                        previousHostId = reportingRobot.LastHostId,
                        newHostId = reported.HostId,
                        previousHostname = reportingRobot.LastHostname,
                        newHostname,
                        previousMovedToRobotId = reportingRobot.HostMovedToRobotId,
                        source
                    }),
                    OccurredAt = now
                });
            }

            foreach (var other in otherRobotsWithSameHost)
            {
                if (other.Id == reportingRobot.Id) continue;

                var alreadyMovedToReporting =
                    other.HostMovedToRobotId == reportingRobot.Id
                    && other.HostMovedAt is not null
                    && (other.HostSeenAt is null || other.HostMovedAt >= other.HostSeenAt);

                if (alreadyMovedToReporting) continue;

                movedUpdates.Add(new RobotHostMoveUpdate(other.Id, reportingRobot.Id, now));

                if (other.HostMovedToRobotId != reportingRobot.Id)
                {
                    audits.Add(new AuditLog
                    {
                        ActorUserId = null,
                        RobotId = other.Id,
                        Action = IFleetRobotHostTracker.HostChangedAuditAction,
                        EntityType = "Robot",
                        EntityId = other.Id.ToString("D"),
                        ResultCode = "SUCCESS",
                        DataJson = JsonSerializer.Serialize(new
                        {
                            robotCode = other.RobotCode,
                            hostId = reported.HostId,
                            movedToRobotId = reportingRobot.Id,
                            movedToRobotCode = reportingRobot.RobotCode,
                            previousMovedToRobotId = other.HostMovedToRobotId,
                            source
                        }),
                        OccurredAt = now
                    });
                }
            }
        }

        var reportingUpdate = hostIdChanged || hostnameChanged || clearingMoved || firstSeen
            ? new RobotHostUpdate(reportingRobot.Id, newHostId, newHostname, now, ClearHostMoved: reported.HostId is not null)
            : null;

        return new RobotHostChangePlan(
            reportingUpdate,
            movedUpdates,
            audits);
    }
}
