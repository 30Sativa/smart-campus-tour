using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Queries.GetRouteLegEvidence;

public sealed class GetRouteLegEvidenceQueryHandler(IRouteRevisionRepository revisions, IRouteRobotTestRepository evidence)
    : IRequestHandler<GetRouteLegEvidenceQuery, RouteLegEvidenceView>
{
    public async Task<RouteLegEvidenceView> Handle(GetRouteLegEvidenceQuery query, CancellationToken ct)
    {
        var revision = await revisions.FindRevisionAsync(query.RouteRevisionId, ct)
            ?? throw new NotFoundException("Route revision", query.RouteRevisionId);
        var stops = await revisions.GetStopsAsync(revision.Id, ct);
        var legs = RouteRobotTestLegPlan.RouteLegs(revision, stops);
        var nodes = legs.SelectMany(leg => new[] { leg.FromNode, leg.ToNode }).Distinct(StringComparer.Ordinal).ToArray();
        var counts = (await evidence.CountLegEvidenceAsync(revision.MapVersionId, nodes, ct))
            .ToDictionary(count => (count.FromNode, count.ToNode));
        var names = RouteRobotTestRunMapper.Names(stops);
        return new RouteLegEvidenceView(revision.Id, legs.Select(leg =>
        {
            var count = counts.GetValueOrDefault((leg.FromNode, leg.ToNode));
            return new RouteLegEvidenceLegView(leg.FromNode, leg.ToNode, RouteLegNodes.Name(leg.FromNode, names),
                RouteLegNodes.Name(leg.ToNode, names), count?.TimesRun ?? 0, count?.TimesWithin ?? 0);
        }).ToArray());
    }
}
