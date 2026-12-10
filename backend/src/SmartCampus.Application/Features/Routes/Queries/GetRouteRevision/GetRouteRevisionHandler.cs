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

public sealed class GetRouteRevisionHandler(IRouteRevisionRepository repo, Tours.TourScheduleSettings schedule) : IRequestHandler<GetRouteRevisionQuery, RouteRevisionView>
{
    public async Task<RouteRevisionView> Handle(GetRouteRevisionQuery q, CancellationToken ct)
    {
        var route = await repo.FindRouteAsync(q.RouteId, ct) ?? throw new NotFoundException("Versioned route", q.RouteId);
        var revision = q.RevisionId.HasValue ? await repo.FindRevisionAsync(q.RevisionId.Value, ct) : await repo.GetCurrentRevisionAsync(q.RouteId, ct);
        if (revision is null || revision.RouteId != q.RouteId) throw new NotFoundException("Route revision", q.RevisionId ?? Guid.Empty);
        return await RouteRevisionMapper.Load(repo, route.Id, revision.Id, q.IncludeHistory, ct, schedule);
    }
}
