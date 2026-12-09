using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record GetPoiCheckRunQuery(Guid RunId) : IRequest<PoiCheckRunView>;

public sealed class GetPoiCheckRunQueryHandler(IPoiCheckRunRepository poiCheckRuns)
    : IRequestHandler<GetPoiCheckRunQuery, PoiCheckRunView>
{
    public async Task<PoiCheckRunView> Handle(GetPoiCheckRunQuery query, CancellationToken ct)
    {
        var run = await poiCheckRuns.FindByIdAsync(query.RunId, ct)
            ?? throw new NotFoundException("POI check run", query.RunId);
        return PoiCheckRunMapper.ToView(run);
    }
}
