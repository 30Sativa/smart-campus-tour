using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PhysicalRobotOption(Guid Id, string RobotCode, string? DisplayName);

public sealed record RobotMapLoadStatusView(
    string State,
    Guid? LoadedMapVersionId,
    string? LoadedPackageSha256,
    DateTimeOffset? MapLoadedAt,
    Guid? OpenCommandId,
    string? OpenCommandState,
    string? LastErrorCode,
    DateTimeOffset? LastErrorAt,
    bool MatchesAssignedMap,
    bool ReportingAfterLoad,
    // When the open LoadMap reached the robot; null while it waits PENDING for the robot's next poll.
    DateTimeOffset? OpenCommandDeliveredAt = null);

public sealed record PhysicalRobotStatus(
    Guid Id,
    string RobotCode,
    string? DisplayName,
    DateTimeOffset? FirstAcceptedSyncAt,
    string? FirstAcceptedMapKey,
    string? FirstAcceptedFrameId,
    string ConnectionStatus,
    DateTimeOffset? LastSyncReceivedAt,
    string CredentialStatus,
    DateTimeOffset? CredentialIssuedAt,
    Guid? CredentialIssuedByUserId,
    string? CredentialIssuedByName,
    string? CredentialHint,
    DateTimeOffset? CredentialRevokedAt,
    Guid? CredentialRevokedByUserId,
    string? CredentialRevokedByName,
    string RowVersion,
    Guid? AssignedMapVersionId,
    string? AssignedAreaName,
    int? AssignedVersionNumber,
    string? AssignedMapKey,
    string? AssignedFrameId,
    DateTimeOffset? MapAssignedAt,
    string? MapAssignedByName,
    string? LatestDeployedMapKey,
    string? LatestDeployedFrameId,
    bool? LatestDeploymentPassed,
    DateTimeOffset? DeactivatedAt,
    string? DeactivationReason,
    bool NeedsInspection,
    Guid? CurrentTourId,
    string? CurrentTourName,
    string? CurrentTourState,
    bool IsDispatchEnabled,
    RobotReadinessView Readiness,
    FleetRejectedReportView? LastRejectedReport = null,
    RobotMapLoadStatusView? MapLoad = null,
    // MapKey/FrameId of the newest ACCEPTED report (in-memory, received at LastSyncReceivedAt); null when none was
    // accepted since the API started. A refused report is in LastRejectedReport instead, never here.
    string? LatestReportMapKey = null,
    string? LatestReportFrameId = null);

/// <summary>Pickers never see a deactivated robot; only the robot page asks for them.</summary>
public sealed record ListPhysicalRobotsQuery(bool IncludeDeactivated = false) : IRequest<IReadOnlyList<PhysicalRobotStatus>>;

public sealed class ListPhysicalRobotsQueryHandler(
    IPhysicalRobotRepository repository,
    IFleetTelemetryStore telemetryStore,
    FleetSyncSettings fleetSyncSettings,
    TimeProvider timeProvider)
    : IRequestHandler<ListPhysicalRobotsQuery, IReadOnlyList<PhysicalRobotStatus>>
{
    public async Task<IReadOnlyList<PhysicalRobotStatus>> Handle(ListPhysicalRobotsQuery query, CancellationToken ct)
    {
        var robots = await repository.ListPhysicalRobotsAsync(ct);
        var latestDeploymentByRobot = (await repository.ListLatestDeploymentChecksAsync(ct))
            .ToDictionary(check => check.RobotId);
        var openLoadMapByRobot = (await repository.ListOpenLoadMapCommandsAsync(ct))
            .ToDictionary(command => command.RobotId);
        var latestByRobot = telemetryStore.GetLatest()
            .ToDictionary(snapshot => snapshot.Robot.RobotCode, StringComparer.OrdinalIgnoreCase);
        var now = timeProvider.GetUtcNow();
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
            return new PhysicalRobotStatus(robot.Id, robot.RobotCode, robot.DisplayName,
                robot.FirstAcceptedSyncAt, robot.FirstAcceptedMapKey, robot.FirstAcceptedFrameId,
                connectionStatus, latest?.ReceivedAt, credentialStatus,
                robot.CredentialIssuedAt, robot.CredentialIssuedByUserId,
                robot.CredentialIssuedByUser?.FullName, robot.CredentialHint,
                robot.CredentialRevokedAt, robot.CredentialRevokedByUserId,
                robot.CredentialRevokedByUser?.FullName,
                Convert.ToBase64String(robot.RowVersion), robot.AssignedMapVersionId,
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
                latest?.Report.FrameId);
        }).ToArray();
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
            RobotMapReadiness.IsReportingOnAssignedMap(robot, latest, now, settings, load?.MapLoadedAt);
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
