using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteRevisionStopInput(Guid PoiRevisionId, int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps);
