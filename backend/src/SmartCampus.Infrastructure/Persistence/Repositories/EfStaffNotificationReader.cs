using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.StaffNotifications.Queries.ListStaffNotifications;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>
/// Reads the newest audit rows of the Staff notification actions, then names each target in one batched read per
/// entity type. <c>AuditLogs.EntityId</c> is text, so targets are parsed here rather than joined in SQL.
/// A robot route test run is Staff's news only when it reached the end with failed points; the filter is in SQL so a
/// run stopped by a heavy error does not take a place in the page.
/// </summary>
public sealed class EfStaffNotificationReader(ApplicationDbContext db) : IStaffNotificationReader
{
    public async Task<IReadOnlyList<StaffNotification>> ListLatestAsync(IReadOnlyList<string> actions, int size, CancellationToken ct)
    {
        var codes = actions.ToArray();
        const string robotRunFailed = StaffNotificationActions.RouteRobotTestFailed;
        const string legsFailed = StaffNotificationActions.RobotRunLegsFailed;
        var rows = await db.AuditLogs.AsNoTracking()
            .Where(audit => codes.Contains(audit.Action) &&
                            (audit.Action != robotRunFailed || audit.ResultCode == legsFailed))
            .OrderByDescending(audit => audit.OccurredAt).ThenByDescending(audit => audit.Id)
            .Take(size)
            .Select(audit => new
            {
                audit.Id, audit.OccurredAt, audit.Action, audit.ResultCode, audit.EntityType, audit.EntityId, audit.RobotId,
                RobotCode = audit.Robot == null ? null : audit.Robot.RobotCode,
                ActorName = audit.ActorUser == null ? null : audit.ActorUser.FullName,
            })
            .ToListAsync(ct);

        Guid[] IdsOf(string entityType) => rows.Where(row => row.EntityType == entityType)
            .Select(row => Guid.TryParse(row.EntityId, out var id) ? id : Guid.Empty)
            .Where(id => id != Guid.Empty).Distinct().ToArray();

        var poiIds = IdsOf(PoiRevisionEntity);
        var pois = await db.PoiProposalRevisions.AsNoTracking()
            .Where(revision => poiIds.Contains(revision.Id))
            .Select(revision => new Target(revision.Id, revision.ProposalId, revision.Name, revision.RevisionNumber))
            .ToDictionaryAsync(target => target.EntityId, ct);
        var routeIds = IdsOf(RouteRevisionEntity);
        var routes = await db.RouteRevisions.AsNoTracking()
            .Where(revision => routeIds.Contains(revision.Id))
            .Select(revision => new Target(revision.Id, revision.RouteId, revision.Name, revision.RevisionNumber))
            .ToDictionaryAsync(target => target.EntityId, ct);
        var mapIds = IdsOf(MapVersionEntity);
        var maps = await db.MapVersions.AsNoTracking()
            .Where(map => mapIds.Contains(map.Id))
            .Select(map => new Target(map.Id, map.Id, map.MapKey, map.VersionNumber))
            .ToDictionaryAsync(target => target.EntityId, ct);
        var runIds = IdsOf(RobotTestRunEntity);
        var runs = runIds.Length == 0 ? [] : await db.RouteRobotTestRuns.AsNoTracking()
            .Where(run => runIds.Contains(run.Id))
            .Include(run => run.RouteRobotTestLegs)
            .Include(run => run.RouteRevision).ThenInclude(revision => revision.RouteRevisionStops)
            .AsSplitQuery()
            .ToDictionaryAsync(run => run.Id, ct);

        return rows.Select(row =>
        {
            Guid.TryParse(row.EntityId, out var entityId);
            var named = row.EntityType switch
            {
                PoiRevisionEntity => pois.GetValueOrDefault(entityId),
                RouteRevisionEntity => routes.GetValueOrDefault(entityId),
                MapVersionEntity => maps.GetValueOrDefault(entityId),
                RobotEntity when row.RobotId is { } robotId => new Target(robotId, robotId, row.RobotCode, null),
                RobotTestRunEntity when runs.GetValueOrDefault(entityId) is { } run =>
                    new Target(run.Id, run.RouteRevision.RouteId, run.RouteRevision.Name, run.RouteRevision.RevisionNumber),
                _ => null,
            };
            var failedPoints = row.EntityType == RobotTestRunEntity && runs.GetValueOrDefault(entityId) is { } failedRun
                ? FailedPoints(failedRun)
                : null;
            return new StaffNotification(row.Id, row.OccurredAt, row.Action, row.ResultCode,
                named?.TargetId, named?.Name, named?.RevisionNumber, row.RobotCode, row.ActorName, failedPoints);
        }).ToArray();
    }

    private const string PoiRevisionEntity = "PoiProposalRevision";
    private const string RouteRevisionEntity = "RouteRevision";
    private const string MapVersionEntity = "MapVersion";
    private const string RobotEntity = "Robot";
    private const string RobotTestRunEntity = "RouteRobotTestRun";

    private static IReadOnlyList<StaffNotificationFailedPoint> FailedPoints(Domain.Entities.RouteRobotTestRun run)
    {
        var stops = run.RouteRevision.RouteRevisionStops.OrderBy(stop => stop.StopOrder).ToArray();
        return RouteRobotTestRunMapper.ToView(run, stops).FailedStops
            .Select(point => new StaffNotificationFailedPoint(point.PoiName, point.FromPoiName, point.Reason, point.OffsetM))
            .ToArray();
    }

    private sealed record Target(Guid EntityId, Guid TargetId, string? Name, int? RevisionNumber);
}
