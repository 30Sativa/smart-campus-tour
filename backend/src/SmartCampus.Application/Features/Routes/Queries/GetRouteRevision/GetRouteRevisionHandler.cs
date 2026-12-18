using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed class GetRouteRevisionHandler(IRouteRevisionRepository repo, Tours.TourScheduleSettings schedule,
    IRouteRobotTestRepository? robotRuns = null) : IRequestHandler<GetRouteRevisionQuery, RouteRevisionView>
{
    public async Task<RouteRevisionView> Handle(GetRouteRevisionQuery q, CancellationToken ct)
    {
        var route = await repo.FindRouteAsync(q.RouteId, ct) ?? throw new NotFoundException("Versioned route", q.RouteId);
        var revision = q.RevisionId.HasValue ? await repo.FindRevisionAsync(q.RevisionId.Value, ct) : await repo.GetCurrentRevisionAsync(q.RouteId, ct);
        if (revision is null || revision.RouteId != q.RouteId) throw new NotFoundException("Route revision", q.RevisionId ?? Guid.Empty);
        var view = await RouteRevisionMapper.Load(repo, route.Id, revision.Id, q.IncludeHistory, ct, schedule);
        return robotRuns is null ? view : view with { LatestRobotRunFailure = await LatestFailureAsync(robotRuns, view, ct) };
    }

    /// <summary>The points of the latest finished robot test run when it ended Failed with failed legs; otherwise null.</summary>
    internal static async Task<RouteRobotRunFailureView?> LatestFailureAsync(IRouteRobotTestRepository robotRuns, RouteRevisionView view,
        CancellationToken ct)
    {
        var runs = await robotRuns.ListRunsForRevisionAsync(view.RevisionId, ct);
        var latest = runs.FirstOrDefault(run => !RouteRobotTestRunStatuses.IsOpen(run.Status));
        if (latest is null || latest.Status != RouteRobotTestRunStatuses.Failed || latest.FailureCode != RouteRobotTestProgress.LegsFailedCode)
            return null;
        var names = view.Stops.Select(stop => new RouteRevisionStopName(stop.PoiRevisionId, stop.Name)).ToArray();
        var proposals = view.Stops.Where(stop => stop.PoiProposalId.HasValue)
            .GroupBy(stop => stop.PoiRevisionId).ToDictionary(group => group.Key, group => group.First().PoiProposalId!.Value);
        var run = RouteRobotTestRunMapper.ToView(latest, names, proposalByPoiRevision: proposals);
        return run.FailedStops.Count == 0 ? null
            : new RouteRobotRunFailureView(run.Id, run.FinishedAt, run.RobotCode, run.RobotDisplayName, run.FailedStops);
    }
}
