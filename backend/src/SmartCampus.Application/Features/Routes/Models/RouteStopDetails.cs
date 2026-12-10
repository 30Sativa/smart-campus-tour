using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteStopDetails(Guid Id, Guid PoiId, string PoiName, int StopOrder,
    int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps);
