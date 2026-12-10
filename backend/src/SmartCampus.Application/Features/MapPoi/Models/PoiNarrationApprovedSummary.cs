using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>NarrationCharacters: <see cref="Routes.RouteRuleSettings.NarrationCharacters"/> of the text (ADR-0076), so
/// the route editor estimates its length with the map version's RouteNarrationCharsPerSecond.</summary>
public sealed record PoiNarrationApprovedSummary(int RevisionNumber, Guid ApprovedByUserId, string ApprovedByName,
    DateTimeOffset ApprovedAt, int NarrationCharacters = 0);
