using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

/// <summary>ADR-0065: how many of a voting route's legs the PASS runs since the newest FAIL have driven.</summary>
public sealed record RouteLegCoverageView(int RequiredCount, int CoveredCount, IReadOnlyList<RouteMissingLegView> MissingLegs);
