namespace SmartCampus.Application.Features.MapPoi.Commands.ConfirmPoiCheckCamera;

/// <summary>
/// ADR-0095, update 2026-12-10: the on-site answer of the Technical Staff member who started the run. <c>PhotoUrl</c> is
/// one photo that member uploaded through the ADR-0078 signed evidence-photo upload; it is required for a PASS.
/// </summary>
public sealed record ConfirmPoiCheckCameraRequest(bool Confirmed, string? Note = null, string? PhotoUrl = null);
