using MediatR;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetPoiCheckRun;

public sealed record GetPoiCheckRunQuery(Guid RunId) : IRequest<PoiCheckRunView>;
