using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetHead.Queries.GetRobotHeadPois;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

/// <summary>Unlocked read for the robot-side POI head (ADR-0045 addendum 14/11/2026); see <see cref="IRobotHeadPoiReader"/>.</summary>
public sealed class EfRobotHeadPoiReader(ApplicationDbContext db) : IRobotHeadPoiReader
{
    public async Task<RobotHeadPoiSet?> GetAsync(string robotCode, CancellationToken cancellationToken)
    {
        var robot = await db.Robots.AsNoTracking()
            .Where(item => item.RobotCode == robotCode && item.DeactivatedAt == null)
            .Select(item => new { item.Id, item.AssignedMapVersionId })
            .SingleOrDefaultAsync(cancellationToken);
        if (robot is null)
            return null;

        var tour = await db.Tours.AsNoTracking()
            .Where(item => item.AssignedRobotId == robot.Id && item.State == TourRuntime.Running && item.RouteRevisionId != null)
            .Select(item => new { item.Id, item.RouteRevisionId })
            .FirstOrDefaultAsync(cancellationToken);
        if (tour is not null)
        {
            var stops = await db.RouteRevisionStops.AsNoTracking()
                .Where(stop => stop.RouteRevisionId == tour.RouteRevisionId)
                .OrderBy(stop => stop.StopOrder)
                .Select(stop => new { stop.Id, stop.Name, stop.X, stop.Y, stop.Yaw, stop.CameraPreset, stop.MapVersionId })
                .ToListAsync(cancellationToken);
            return new RobotHeadPoiSet(RobotHeadPoiSources.Tour, tour.Id, stops.FirstOrDefault()?.MapVersionId,
                stops.Select(stop => new RobotHeadPoiView(stop.Id, stop.Name, stop.X, stop.Y, stop.Yaw, stop.CameraPreset)).ToArray());
        }

        if (robot.AssignedMapVersionId is not { } mapVersionId)
            return new RobotHeadPoiSet(RobotHeadPoiSources.None, null, null, []);

        // Every POI on the robot's map: its latest revision that passed verification (a newer draft or FAIL does not count).
        var passed = await db.PoiVerificationRecords.AsNoTracking()
            .Where(record => record.MapVersionId == mapVersionId && record.ResultCode == "PASS" &&
                             record.ProposalRevision.Proposal.DiscardedAt == null)
            .Select(record => new
            {
                record.ProposalRevision.ProposalId,
                record.ProposalRevision.RevisionNumber,
                record.ProposalRevision.Name,
                record.ProposalRevision.X,
                record.ProposalRevision.Y,
                record.ProposalRevision.Yaw,
                record.ProposalRevision.CameraPreset
            })
            .ToListAsync(cancellationToken);

        // The POI this robot is being driven to for a POI check run (ADR-0095), until the run has a result: the team
        // checks a POI by driving the robot to it, so the head turns to that revision's preset on arrival as on a Tour,
        // before the POI has passed (16/12/2026). It replaces the same POI's older passed revision.
        var checking = await db.PoiCheckRuns.AsNoTracking()
            .Where(run => run.PhysicalRobotId == robot.Id && run.MapVersionId == mapVersionId && run.Result == null &&
                          (run.Status == PoiCheckRunStatuses.Queued || run.Status == PoiCheckRunStatuses.Running ||
                           run.Status == PoiCheckRunStatuses.Arrived))
            .OrderByDescending(run => run.StartedAt)
            .Select(run => new
            {
                run.ProposalId,
                run.PoiRevision.Name,
                run.PoiRevision.X,
                run.PoiRevision.Y,
                run.PoiRevision.Yaw,
                run.PoiRevision.CameraPreset
            })
            .FirstOrDefaultAsync(cancellationToken);

        var views = passed
            .GroupBy(item => item.ProposalId)
            .Select(group => group.MaxBy(item => item.RevisionNumber)!)
            .Where(item => checking is null || item.ProposalId != checking.ProposalId)
            .Select(item => new RobotHeadPoiView(item.ProposalId, item.Name, item.X, item.Y, item.Yaw, item.CameraPreset))
            .ToList();
        if (checking is not null)
        {
            views.Add(new RobotHeadPoiView(checking.ProposalId, checking.Name, checking.X, checking.Y, checking.Yaw,
                checking.CameraPreset));
        }

        var pois = views.OrderBy(item => item.Name, StringComparer.CurrentCulture).ToArray();
        return new RobotHeadPoiSet(RobotHeadPoiSources.Map, null, mapVersionId, pois);
    }
}
