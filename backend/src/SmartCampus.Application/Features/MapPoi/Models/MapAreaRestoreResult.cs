namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record MapAreaRestoreResult(
    string AreaKey,
    string DisplayName,
    MapVersionView? RestoredVersion,
    IReadOnlyList<MapVersionView> RestoredVersions,
    IReadOnlyList<MapAreaRestoreSkippedVersion> SkippedVersions,
    string Summary);
