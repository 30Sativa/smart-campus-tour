using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>When the older FAIL that still stands for a revision's fingerprint was recorded, and why.</summary>
public sealed record PoiPreviousResultView(DateTimeOffset RecordedAt, string? Reason);
