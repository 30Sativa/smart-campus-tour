namespace SmartCampus.Application.Features.MapPoi;

/// <summary>One version of an area as the area actions need it: no package bytes.</summary>
public sealed record MapAreaVersionState(Guid Id, int VersionNumber, DateTimeOffset? RetiredAt);

/// <summary>What stops "Ngừng sử dụng khu vực": robot codes and Tour names.</summary>
public sealed record MapAreaRetireBlockers(IReadOnlyList<string> RobotCodes, IReadOnlyList<string> TourNames)
{
    public bool IsEmpty => RobotCodes.Count == 0 && TourNames.Count == 0;
}

/// <summary>
/// Rows that refer to an area or one of its versions, counted in SQL. Any non-zero count makes the area "đã có dữ liệu":
/// it can only be retired, never deleted.
/// </summary>
public sealed record MapAreaReferenceCounts(
    int MapAssignments,
    int DeploymentChecks,
    int Pois,
    int Routes,
    int Tours,
    int RunningMappingSessions,
    int OtherAreaReferences)
{
    public static readonly MapAreaReferenceCounts None = new(0, 0, 0, 0, 0, 0, 0);

    public bool IsEmpty => MapAssignments == 0 && DeploymentChecks == 0 && Pois == 0 && Routes == 0 && Tours == 0 &&
        RunningMappingSessions == 0 && OtherAreaReferences == 0;
}

/// <summary>How many rows "Xóa khu vực" removed.</summary>
public sealed record MapAreaDeletion(int DeletedVersionCount, int DeletedMappingSessionCount, int DeletedMappingCommandCount);

public sealed record RetireMapAreaRequest(string? Reason);

public sealed record MapAreaRetirementResult(string AreaKey, string DisplayName, int RetiredVersionCount);

public sealed record MapAreaRestoreSkippedVersion(
    Guid MapVersionId,
    int VersionNumber,
    string Reason,
    string? ConflictAreaName = null,
    int? ConflictVersionNumber = null);

public sealed record MapAreaRestoreResult(
    string AreaKey,
    string DisplayName,
    MapVersionView? RestoredVersion,
    IReadOnlyList<MapVersionView> RestoredVersions,
    IReadOnlyList<MapAreaRestoreSkippedVersion> SkippedVersions,
    string Summary);

public sealed record MapAreaDeleteResult(string AreaKey, string DisplayName, int DeletedVersionCount, int DeletedMappingSessionCount);
