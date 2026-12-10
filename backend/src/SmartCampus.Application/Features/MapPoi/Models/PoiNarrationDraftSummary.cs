using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiNarrationDraftSummary(int RevisionNumber, Guid LastEditedByUserId, string LastEditedByName,
    DateTimeOffset LastEditedAt, string RowVersion, int NarrationCharacters = 0);
