namespace SmartCampus.Domain.Entities;

/// <summary>End reasons a mapping session closes with (ADR-0092); robot failure codes are stored as reported.</summary>
public static class MappingEndReasons
{
    public const string CancelledByStaff = "CANCELLED_BY_STAFF";
    public const string RobotLost = "ROBOT_LOST";
    public const string StartTimeout = "START_TIMEOUT";
    public const string StopTimeout = "STOP_TIMEOUT";
    public const string LaunchFailed = "LAUNCH_FAILED";
    public const string PackageInvalid = "PACKAGE_INVALID";
    public const string PackageDuplicate = "MAP_PACKAGE_DUPLICATE";
    public const string UploadMissing = "UPLOAD_MISSING";
    public const string StopRejected = "STOP_REJECTED";
    public const string StartRejected = "START_REJECTED";
    /// <summary>The bridge that got StartMapping restarted before it answered (ADR-0092 update 2026-12-16).</summary>
    public const string StreamChanged = "STREAM_CHANGED";
    /// <summary>The bridge could not parse the delivered command (older than the backend, or a malformed field); it
    /// answers TERMINAL FAILED BAD_COMMAND instead of dropping it, and the session fails with that reason.</summary>
    public const string BadCommand = "BAD_COMMAND";
    /// <summary>The package arrived for an area whose versions are all retired (ADR-0097); it is not added as a version.</summary>
    public const string AreaRetired = "AREA_RETIRED";
}
