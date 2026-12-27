namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>Narration version states (ADR-0060). SQL CHECK CK_PoiNarrationRevisions_State holds the same list.</summary>
public static class PoiNarrationStates
{
    public const string Draft = "DRAFT";
    public const string Approved = "APPROVED";
    public const string Superseded = "SUPERSEDED";
    public const string Discarded = "DISCARDED";
}
