namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>Approves or discards one narration draft (ADR-0060).</summary>
public sealed record ChangePoiNarrationRequest(Guid RequestId, string ExpectedRowVersion);
