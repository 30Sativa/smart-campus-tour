namespace SmartCampus.Application.Features.MapPoi.PoiImport.Models;

/// <summary>Ready false: files that ask for PASS are imported for the verification queue instead (ADR-0066).</summary>
public sealed record PoiImportRobotReadiness(bool Ready, string? Code, string? Message);
