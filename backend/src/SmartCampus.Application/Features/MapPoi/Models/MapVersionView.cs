namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record MapVersionView(
    Guid Id, string AreaKey, string AreaName, int VersionNumber, string MapKey,
    string PackageFileName, string PackageSha256, string ImageFileName, int ImageWidth, int ImageHeight,
    decimal Resolution, decimal OriginX, decimal OriginY, decimal OriginYaw, bool Negate,
    decimal OccupiedThreshold, decimal FreeThreshold, string FrameId, string ValidationStatus,
    Guid UploadedByUserId, DateTimeOffset UploadedAt,
    string Status, DateTimeOffset? RetiredAt, Guid? RetiredByUserId, string? RetiredByName, string? RetirementReason,
    string RowVersion,
    // ADR-0092: UPLOAD | ROBOT_SCAN | EDITED; the scan robot and times only for ROBOT_SCAN, the source version only for EDITED.
    string Source = MapVersionSources.Upload, Guid? SourceMapVersionId = null, int? SourceVersionNumber = null,
    Guid? ScannedByRobotId = null, string? ScannedByRobotCode = null, DateTimeOffset? ScanStartedAt = null,
    DateTimeOffset? ScanEndedAt = null,
    // Rule A1 (ADR-0099): populated when this new version replaced an unchecked version and auto-reassigned its robot.
    int? ReplacedVersionNumber = null, Guid? ReassignedRobotId = null, string? ReassignedRobotCode = null);
