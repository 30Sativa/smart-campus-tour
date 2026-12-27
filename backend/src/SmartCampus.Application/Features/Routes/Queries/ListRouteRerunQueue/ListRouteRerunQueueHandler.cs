using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Tours.Scheduling;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteRerunQueue;

public sealed class ListRouteRerunQueueHandler(IRouteRevisionRepository repo, TourScheduleSettings schedule) : IRequestHandler<ListRouteRerunQueueQuery, IReadOnlyList<RouteRevisionView>>
{
    public async Task<IReadOnlyList<RouteRevisionView>> Handle(ListRouteRerunQueueQuery q, CancellationToken ct)
    {
        var current = await repo.ListCurrentRevisionIdsAsync(null, null, "name", 1, 100, ct, isActive: true);
        var views = new List<RouteRevisionView>();
        foreach (var id in current.Items)
        {
            if (await repo.FindRevisionAsync(id, ct) is not { } revision) continue;
            var view = await RouteRevisionMapper.Load(repo, revision.RouteId, revision.Id, false, ct, schedule);
            if (view.VerificationStatus == "PASS" && view.TestRuns.SingleOrDefault(run => run.Id == view.EffectiveTestRunId) is { MeasurementBasis: null })
                views.Add(view);
        }
        return views;
    }
}
