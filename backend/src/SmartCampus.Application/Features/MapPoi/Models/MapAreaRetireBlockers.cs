namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>
/// What stops "Ngừng sử dụng khu vực": robots holding a version, Tour names, and robots whose scan of the area is still
/// RUNNING or SAVING (its package would otherwise land as an in-use version of a retired area).
/// </summary>
public sealed record MapAreaRetireBlockers(IReadOnlyList<string> RobotCodes, IReadOnlyList<string> TourNames,
    IReadOnlyList<string> ScanningRobotCodes)
{
    public bool IsEmpty => RobotCodes.Count == 0 && TourNames.Count == 0 && ScanningRobotCodes.Count == 0;
}
