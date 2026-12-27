using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0079: a POI made with the form carries its first narration draft.</summary>
internal static class PoiTestNarration
{
    public static readonly PoiNarrationDraft Draft = new("Thuyết minh thử.");
}
