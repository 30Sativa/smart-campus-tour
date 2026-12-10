using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

/// <summary>One driven step of a voting-route run, from the stops of the revision the run was recorded on; Name and
/// StopOrder are null only for an id that revision does not have.</summary>
public sealed record RouteTestRunStopView(Guid StopId, int? StopOrder, string? Name, Guid? PoiRevisionId);
