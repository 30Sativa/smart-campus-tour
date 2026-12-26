using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiScheduledTours;

public sealed class ListPoiScheduledToursQueryHandler(IPoiProposalRepository proposalRepository)
    : IRequestHandler<ListPoiScheduledToursQuery, IReadOnlyList<RouteScheduledTourView>>
{
    public async Task<IReadOnlyList<RouteScheduledTourView>> Handle(ListPoiScheduledToursQuery query, CancellationToken ct)
    {
        _ = await proposalRepository.FindProposalAsync(query.ProposalId, ct)
            ?? throw new NotFoundException("POI proposal", query.ProposalId);
        return await proposalRepository.ListScheduledToursUsingAsync(query.ProposalId, ct);
    }
}
