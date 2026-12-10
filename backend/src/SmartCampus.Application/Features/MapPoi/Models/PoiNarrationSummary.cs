using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiNarrationSummary(PoiNarrationApprovedSummary? Approved, PoiNarrationDraftSummary? Draft);
