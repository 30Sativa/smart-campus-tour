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

public sealed class ListRouteRevisionQueueHandler(IRouteRevisionRepository repo, Tours.TourScheduleSettings schedule) : IRequestHandler<ListRouteRevisionQueueQuery, IReadOnlyList<RouteRevisionView>>
{
    public async Task<IReadOnlyList<RouteRevisionView>> Handle(ListRouteRevisionQueueQuery q, CancellationToken ct)
    {
        var revisions = await repo.ListSubmittedPendingAsync(ct);
        var views = new List<RouteRevisionView>(revisions.Count);
        foreach (var item in revisions)
        {
            var view = await RouteRevisionMapper.Load(repo, item.RouteId, item.Id, false, ct, schedule);
            // A save that only changed dwell or narration already has the result of its path (ADR-0023 addendum): it is not
            // waiting for a first run, and the passed or failed list shows it with that result.
            // ADR-0102: a returned revision waits for Staff, not for a run.
            if (view.VerificationStatus is not ("PASS" or "FAIL" or RouteRevisionReturns.Returned)) views.Add(view);
        }
        return views;
    }
}
