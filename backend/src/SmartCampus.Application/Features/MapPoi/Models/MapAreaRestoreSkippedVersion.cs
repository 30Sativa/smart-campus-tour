namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record MapAreaRestoreSkippedVersion(
    Guid MapVersionId,
    int VersionNumber,
    string Reason,
    string? ConflictAreaName = null,
    int? ConflictVersionNumber = null);
