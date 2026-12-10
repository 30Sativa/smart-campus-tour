using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteRevisionStopInput(Guid PoiRevisionId, int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps);
