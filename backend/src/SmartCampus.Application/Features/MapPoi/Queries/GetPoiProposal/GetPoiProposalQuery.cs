using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetPoiProposal;

public sealed record GetPoiProposalQuery(Guid Id) : IRequest<PoiProposalView>;
