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

public sealed class ListRouteRerunQueueHandler(IRouteRevisionRepository repo, Tours.TourScheduleSettings schedule) : IRequestHandler<ListRouteRerunQueueQuery, IReadOnlyList<RouteRevisionView>>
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
