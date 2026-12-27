using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiProposals;

public sealed record ListPoiProposalsQuery(Guid? MapVersionId) : IRequest<IReadOnlyList<PoiProposalView>>;
