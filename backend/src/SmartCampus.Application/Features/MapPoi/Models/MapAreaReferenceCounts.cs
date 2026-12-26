namespace SmartCampus.Application.Features.MapPoi.Models;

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
