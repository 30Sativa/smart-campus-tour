using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteStopInput(Guid PoiId, int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps);
