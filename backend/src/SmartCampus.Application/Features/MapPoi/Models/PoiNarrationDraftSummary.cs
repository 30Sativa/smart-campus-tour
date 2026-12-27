namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record PoiNarrationDraftSummary(int RevisionNumber, Guid LastEditedByUserId, string LastEditedByName,
    DateTimeOffset LastEditedAt, string RowVersion, int NarrationCharacters = 0);
