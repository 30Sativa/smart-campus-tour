using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiNarrations;

public sealed class ListPoiNarrationsQueryHandler(IPoiProposalRepository proposalRepository)
    : IRequestHandler<ListPoiNarrationsQuery, IReadOnlyList<PoiNarrationRevisionView>>
{
    public async Task<IReadOnlyList<PoiNarrationRevisionView>> Handle(ListPoiNarrationsQuery query, CancellationToken ct)
    {
        _ = await proposalRepository.FindProposalAsync(query.ProposalId, ct)
            ?? throw new NotFoundException("POI proposal", query.ProposalId);
        return (await proposalRepository.ListNarrationsAsync(query.ProposalId, ct)).Select(PoiNarrationRules.ToView).ToArray();
    }
}
