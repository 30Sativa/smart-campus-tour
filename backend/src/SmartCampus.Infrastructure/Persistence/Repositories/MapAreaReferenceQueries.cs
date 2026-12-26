using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>
/// Counts, in SQL, every row that refers to a map area or one of its versions. "Xóa khu vực" runs it under the area
/// and map-preparation locks; the area list runs it for its canDelete hint. One place, so both apply the same rules.
/// </summary>
internal static class MapAreaReferenceQueries
{
    public static async Task<IReadOnlyDictionary<string, MapAreaReferenceCounts>> CountAsync(
        ApplicationDbContext db, IReadOnlyCollection<string> areaKeys, CancellationToken cancellationToken)
    {
        var keys = areaKeys.Distinct(StringComparer.Ordinal).ToArray();
        var result = new Dictionary<string, MapAreaReferenceCounts>(StringComparer.Ordinal);
        if (keys.Length == 0) return result;
        var versions = db.MapVersions.AsNoTracking().Where(version => keys.Contains(version.AreaKey));

        // Map assignment, cleared ones included: a robot holding the area or one of its versions now, every LoadMap an
        // assignment queued (clearing queues one without a map, so the earlier one stays) and a robot that reported
        // having loaded one of its versions.
        var robotsNow = await PairsAsync(db.Robots.AsNoTracking()
            .Where(robot => robot.AssignedAreaKey != null && keys.Contains(robot.AssignedAreaKey))
            .Select(robot => new AreaRef(robot.AssignedAreaKey!, robot.Id)), cancellationToken);
        robotsNow.AddRange(await PairsAsync(db.Robots.AsNoTracking()
            .Join(versions, robot => robot.AssignedMapVersionId, version => (Guid?)version.Id,
                (robot, version) => new AreaRef(version.AreaKey, robot.Id)), cancellationToken));
        var loadMapCommands = await CountByAreaAsync(db.RobotCommands.AsNoTracking()
            .Join(versions, command => command.MapVersionId, version => (Guid?)version.Id, (command, version) => version.AreaKey),
            cancellationToken);
        var loadedMaps = await CountByAreaAsync(db.RobotMapLoads.AsNoTracking()
            .Join(versions, load => load.LoadedMapVersionId, version => (Guid?)version.Id, (load, version) => version.AreaKey),
            cancellationToken);

        var deploymentChecks = await CountByAreaAsync(db.MapDeploymentChecks.AsNoTracking()
            .Join(versions, check => check.MapVersionId, version => version.Id, (check, version) => version.AreaKey),
            cancellationToken);

        // A POI counts once, however many of its rows refer to the area.
        var pois = await PairsAsync(db.PoiProposals.AsNoTracking()
            .Where(proposal => proposal.SourceAreaKey != null && keys.Contains(proposal.SourceAreaKey))
            .Select(proposal => new AreaRef(proposal.SourceAreaKey!, proposal.Id)), cancellationToken);
        pois.AddRange(await PairsAsync(db.PoiProposalRevisions.AsNoTracking()
            .Join(versions, revision => revision.MapVersionId, version => version.Id,
                (revision, version) => new AreaRef(version.AreaKey, revision.ProposalId)), cancellationToken));
        pois.AddRange(await PairsAsync(db.PoiVerificationRecords.AsNoTracking()
            .Join(versions, record => record.MapVersionId, version => version.Id,
                (record, version) => new { version.AreaKey, record.ProposalRevisionId })
            .Join(db.PoiProposalRevisions.AsNoTracking(), record => record.ProposalRevisionId, revision => revision.Id,
                (record, revision) => new AreaRef(record.AreaKey, revision.ProposalId)), cancellationToken));
        pois.AddRange(await PairsAsync(db.PoiImportReceipts.AsNoTracking()
            .Join(versions, receipt => receipt.MapVersionId, version => version.Id,
                (receipt, version) => new AreaRef(version.AreaKey, receipt.ProposalId)), cancellationToken));
        pois.AddRange(await PairsAsync(db.PoiCheckRuns.AsNoTracking()
            .Join(versions, run => run.MapVersionId, version => version.Id,
                (run, version) => new AreaRef(version.AreaKey, run.ProposalId)), cancellationToken));

        var routes = await PairsAsync(db.RouteRevisions.AsNoTracking()
            .Join(versions, revision => revision.MapVersionId, version => version.Id,
                (revision, version) => new AreaRef(version.AreaKey, revision.RouteId)), cancellationToken);
        // Any Tour on a route revision of the area, whatever its state.
        var tours = await PairsAsync(db.Tours.AsNoTracking()
            .Join(db.RouteRevisions.AsNoTracking(), tour => tour.RouteRevisionId, revision => (Guid?)revision.Id,
                (tour, revision) => new { tour.Id, revision.MapVersionId })
            .Join(versions, tour => tour.MapVersionId, version => version.Id, (tour, version) => new AreaRef(version.AreaKey, tour.Id)),
            cancellationToken);

        var runningSessions = await CountByAreaAsync(db.MappingSessions.AsNoTracking()
            .Where(session => keys.Contains(session.AreaKey) && (session.State == "RUNNING" || session.State == "SAVING"))
            .Select(session => session.AreaKey), cancellationToken);

        // A version or a scan session of another area that points at one of these versions: deleting would break it.
        var otherVersions = await CountByAreaAsync(db.MapVersions.AsNoTracking()
            .Join(versions, other => other.SourceMapVersionId, version => (Guid?)version.Id,
                (other, version) => new { Owner = other.AreaKey, version.AreaKey })
            .Where(pair => pair.Owner != pair.AreaKey).Select(pair => pair.AreaKey), cancellationToken);
        var otherSessions = await CountByAreaAsync(db.MappingSessions.AsNoTracking()
            .Join(versions, session => session.ResultMapVersionId, version => (Guid?)version.Id,
                (session, version) => new { Owner = session.AreaKey, version.AreaKey })
            .Where(pair => pair.Owner != pair.AreaKey).Select(pair => pair.AreaKey), cancellationToken);

        foreach (var key in keys)
            result[key] = new MapAreaReferenceCounts(
                MapAssignments: Distinct(robotsNow, key) + Get(loadMapCommands, key) + Get(loadedMaps, key),
                DeploymentChecks: Get(deploymentChecks, key),
                Pois: Distinct(pois, key),
                Routes: Distinct(routes, key),
                Tours: Distinct(tours, key),
                RunningMappingSessions: Get(runningSessions, key),
                OtherAreaReferences: Get(otherVersions, key) + Get(otherSessions, key));
        return result;
    }

    private static async Task<List<AreaRef>> PairsAsync(IQueryable<AreaRef> query, CancellationToken cancellationToken) =>
        await query.ToListAsync(cancellationToken);

    private static async Task<Dictionary<string, int>> CountByAreaAsync(IQueryable<string> areaKeys, CancellationToken cancellationToken) =>
        await areaKeys.GroupBy(areaKey => areaKey)
            .Select(group => new { AreaKey = group.Key, Count = group.Count() })
            .ToDictionaryAsync(row => row.AreaKey, row => row.Count, StringComparer.Ordinal, cancellationToken);

    private static int Get(Dictionary<string, int> counts, string key) => counts.GetValueOrDefault(key);

    private static int Distinct(List<AreaRef> refs, string key) =>
        refs.Where(item => string.Equals(item.AreaKey, key, StringComparison.Ordinal)).Select(item => item.Id).Distinct().Count();

    private sealed record AreaRef(string AreaKey, Guid Id);
}
