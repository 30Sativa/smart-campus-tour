using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi.Common;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;

public sealed class ListPhysicalRobotsQueryHandler(
    IPhysicalRobotRepository repository,
    IFleetTelemetryStore telemetryStore,
    FleetSyncSettings fleetSyncSettings,
    TimeProvider timeProvider,
    IMappingSessionRepository? mappingSessions = null,
    IRobotCommandPollTracker? polls = null,
    Mapping.MappingSettings? mappingSettings = null,
    IPoiCheckRunRepository? poiCheckRuns = null,
    BridgeVersionSettings? bridgeSettings = null,
    IMapVersionRepository? mapVersions = null)
    : IRequestHandler<ListPhysicalRobotsQuery, IReadOnlyList<PhysicalRobotStatus>>
{
    public async Task<IReadOnlyList<PhysicalRobotStatus>> Handle(ListPhysicalRobotsQuery query, CancellationToken ct)
    {
        var robots = await repository.ListPhysicalRobotsAsync(ct);
        var latestDeploymentByRobot = (await repository.ListLatestDeploymentChecksAsync(ct))
            .ToDictionary(check => check.RobotId);
        var openLoadMapByRobot = (await repository.ListOpenLoadMapCommandsAsync(ct))
            .ToDictionary(command => command.RobotId);
        var openNavByRobot = (await repository.ListOpenNavCommandsAsync(ct))
            .ToDictionary(command => command.RobotId);
        var openPoiCheckRobotIds = poiCheckRuns is null
            ? new HashSet<Guid>()
            : (await poiCheckRuns.ListOpenPoiCheckRunRobotIdsAsync(ct));
        var latestByRobot = telemetryStore.GetLatest()
            .ToDictionary(snapshot => snapshot.Robot.RobotCode, StringComparer.OrdinalIgnoreCase);
        var mappingByRobot = mappingSessions is null ? new Dictionary<Guid, Domain.Entities.MappingSession>()
            : (await mappingSessions.ListAsync(activeOnly: true, take: 100, ct)).ToDictionary(session => session.RobotId);
        var now = timeProvider.GetUtcNow();
        var openCommandsByRobot = mappingSessions is null ? new Dictionary<Guid, Domain.Entities.RobotCommand[]>()
            : (await mappingSessions.ListOpenPrimaryCommandsAsync(ct)).GroupBy(c => c.RobotId)
                .ToDictionary(g => g.Key, g => g.ToArray());
        var openByRobot = openCommandsByRobot.ToDictionary(kvp => kvp.Key, kvp => kvp.Value.Any(Mapping.MappingStartRules.Blocks));
        var reservedByRobot = mappingSessions is null ? new Dictionary<Guid, string>()
            : await mappingSessions.ListEffectiveReservationTourNamesAsync(now, ct);
        var startSettings = mappingSettings ?? new Mapping.MappingSettings();
        var robotById = robots.ToDictionary(robot => robot.Id);
        var assignedVersionIds = robots.Where(r => r.AssignedMapVersionId is not null).Select(r => r.AssignedMapVersionId!.Value).Distinct().ToArray();
        var checkedVersionIds = new HashSet<Guid>();
        if (mapVersions is not null)
        {
            foreach (var versionId in assignedVersionIds)
                if (await mapVersions.HasPassedDeploymentCheckAsync(versionId, ct))
                    checkedVersionIds.Add(versionId);
        }
        else
        {
            foreach (var check in latestDeploymentByRobot.Values)
                if (check.LocalizationPassed && check.DisplayPassed)
                    checkedVersionIds.Add(check.MapVersionId);
        }
        return robots.Where(robot => query.IncludeDeactivated || !robot.IsDeactivated).Select(robot =>
        {
            latestByRobot.TryGetValue(robot.RobotCode, out var latest);
            var lastRejected = FleetConnectionStatus.LastRejected(robot, latest,
                telemetryStore.GetLatestRejected(robot.RobotCode), now, fleetSyncSettings);
            var connectionStatus = FleetConnectionStatus.Of(robot, latest, lastRejected, now, fleetSyncSettings);
            latestDeploymentByRobot.TryGetValue(robot.Id, out var latestDeployment);
            openLoadMapByRobot.TryGetValue(robot.Id, out var openLoadMap);
            var credentialStatus = robot.CredentialStatus;
            var mapLoad = BuildMapLoadView(robot, openLoadMap, latest, now, fleetSyncSettings);
            var reportingOnAssigned = RobotMapReadiness.IsReportingOnAssignedMap(robot, latest, now, fleetSyncSettings);
            var movedTo = robot.HostMovedToRobot
                ?? (robot.HostMovedToRobotId is { } movedId && robotById.TryGetValue(movedId, out var movedTarget) ? movedTarget : null);
            mappingByRobot.TryGetValue(robot.Id, out var scan);
            var lastPollAt = polls?.LastPollAt(robot.Id);
            var mappingStart = Mapping.MappingStartView.From(Mapping.MappingStartRules.Check(new Mapping.MappingStartFacts(robot, lastPollAt, scan,
                reservedByRobot.TryGetValue(robot.Id, out var reservedFor) ? reservedFor : null,
                openByRobot.TryGetValue(robot.Id, out var blocking) && blocking), now, startSettings));
            openNavByRobot.TryGetValue(robot.Id, out var openNav);
            var hasOpenPrimary = openCommandsByRobot.TryGetValue(robot.Id, out var primaryCommands) && primaryCommands.Length > 0;
            var navStartGate = BuildNavStartGate(robot, scan is not null, hasOpenPrimary || openPoiCheckRobotIds.Contains(robot.Id));
            return new PhysicalRobotStatus(robot.Id, robot.RobotCode, robot.DisplayName,
                robot.FirstAcceptedSyncAt, robot.FirstAcceptedMapKey, robot.FirstAcceptedFrameId,
                connectionStatus, latest?.ReceivedAt, credentialStatus,
                robot.CredentialIssuedAt, robot.CredentialIssuedByUserId,
                robot.CredentialIssuedByUser?.FullName, robot.CredentialHint,
                robot.CredentialRevokedAt, robot.CredentialRevokedByUserId,
                robot.CredentialRevokedByUser?.FullName,
                Convert.ToBase64String(robot.RowVersion), robot.ConfigVersion, robot.AssignedMapVersionId,
                robot.AssignedMapVersion?.AreaKeyNavigation.DisplayName,
                robot.AssignedMapVersion?.VersionNumber, robot.AssignedMapVersion?.MapKey,
                robot.AssignedMapVersion?.FrameId, robot.MapAssignedAt, robot.MapAssignedByUser?.FullName,
                latestDeployment?.MapVersion.MapKey, latestDeployment?.MapVersion.FrameId,
                latestDeployment is null ? null : latestDeployment.LocalizationPassed && latestDeployment.DisplayPassed,
                robot.DeactivatedAt, robot.DeactivationReason,
                robot.NeedsInspection, robot.CurrentTourId, robot.CurrentTour?.Name, robot.CurrentTour?.State,
                robot.IsDispatchEnabled,
                RobotMapReadiness.ToView(robot, latestDeployment, reportingOnAssigned),
                lastRejected,
                mapLoad,
                latest?.Report.MapKey,
                latest?.Report.FrameId,
                scan is not null
                    ? new Mapping.ActiveMappingSessionView(scan.Id, scan.AreaKey, scan.AreaKeyNavigation.DisplayName, scan.State, scan.StartedAt, scan.FirstPreviewAt)
                    : null,
                robot.LastHostId,
                robot.LastHostname,
                robot.HostSeenAt,
                robot.HostMovedToRobotId,
                movedTo?.RobotCode,
                movedTo?.DisplayName,
                robot.HostMovedAt,
                lastPollAt,
                mappingStart,
                robot.NavActive,
                robot.NavChangedAt,
                openNav?.Kind,
                robot.LastNavErrorCode,
                robot.LastNavErrorMessage,
                robot.LastNavErrorAt,
                navStartGate,
                BridgeVersion.View(robot, bridgeSettings ?? new BridgeVersionSettings()),
                robot.AssignedMapVersion?.AreaKey,
                robot.AssignedMapVersionId is { } assignedId ? checkedVersionIds.Contains(assignedId) : null,
                RobotSavedPose.ForAssignedMap(robot));
        }).ToArray();
    }

    private static NavStartGateView BuildNavStartGate(Domain.Entities.Robot robot, bool isMapping, bool isCommandBusy)
    {
        if (robot.IsDeactivated)
            return new NavStartGateView(false, "ROBOT_DEACTIVATED");
        if (isMapping)
            return new NavStartGateView(false, "NAV_MAPPING");
        if (robot.AssignedMapVersionId is null || robot.RobotMapLoad?.LoadedMapVersionId != robot.AssignedMapVersionId)
            return new NavStartGateView(false, "NAV_NO_MAP");
        if (robot.CurrentTourId is not null || isCommandBusy)
            return new NavStartGateView(false, "NAV_BUSY");
        return new NavStartGateView(true, null);
    }

    private static RobotMapLoadStatusView BuildMapLoadView(
        Domain.Entities.Robot robot,
        Domain.Entities.RobotCommand? openLoadMap,
        FleetTelemetrySnapshot? latest,
        DateTimeOffset now,
        FleetSyncSettings settings)
    {
        var load = robot.RobotMapLoad;
        var matches = RobotMapReadiness.MatchesAssignedMapLoad(robot, load);
        var reportingAfterLoad = matches &&
            RobotMapReadiness.IsReportingOnAssignedMap(robot, latest, now, settings, load?.MapLoadedAt) &&
            latest!.Report.Pose is not null;
        var hasErrorSinceAssign = load?.LastMapLoadErrorCode is not null &&
            (robot.MapAssignedAt is null || (load.LastMapLoadErrorAt is { } errAt && errAt >= robot.MapAssignedAt.Value));

        var state = robot.AssignedMapVersionId is null
            ? (openLoadMap is not null ? "LOADING" : "UNASSIGNED")
            : openLoadMap is not null ? "LOADING"
            : matches ? "LOADED"
            : hasErrorSinceAssign ? "FAILED"
            : "NOT_LOADED";

        return new RobotMapLoadStatusView(
            state,
            load?.LoadedMapVersionId,
            load?.LoadedPackageSha256 is { } sha ? Convert.ToHexStringLower(sha) : null,
            load?.MapLoadedAt,
            openLoadMap?.Id,
            openLoadMap?.State,
            load?.LastMapLoadErrorCode,
            load?.LastMapLoadErrorAt,
            matches,
            reportingAfterLoad,
            openLoadMap?.DeliveredAt);
    }
}
