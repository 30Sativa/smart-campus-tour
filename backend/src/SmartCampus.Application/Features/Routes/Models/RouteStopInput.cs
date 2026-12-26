using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteStopInput(Guid PoiId, int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps);
