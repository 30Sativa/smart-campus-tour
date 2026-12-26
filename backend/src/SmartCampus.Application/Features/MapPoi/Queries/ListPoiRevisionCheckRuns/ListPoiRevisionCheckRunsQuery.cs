using MediatR;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiRevisionCheckRuns;

public sealed record ListPoiRevisionCheckRunsQuery(Guid PoiRevisionId) : IRequest<PoiRevisionCheckRunsView>;
