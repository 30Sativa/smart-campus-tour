namespace SmartCampus.Application.Common.Abstractions.Mapping;

/// <summary>The newest preview frame of each mapping session, in memory only (ADR-0092): frames are never stored.</summary>
public interface IMappingPreviewStore
{
    /// <summary>False when the previous accepted frame of the session arrived less than <paramref name="minimumGap"/> ago.</summary>
    bool TryPut(Guid sessionId, MappingPreviewFrame frame, TimeSpan minimumGap);
    MappingPreviewFrame? Get(Guid sessionId);
    void Remove(Guid sessionId);
}

/// <param name="Grid">The OccupancyGrid the PNG was drawn from, when the robot sent it (older bridges do not).</param>
/// <param name="Pose">The robot in the map frame when the frame was drawn, or null (no TF, or an older bridge).</param>
/// <param name="LastMapChangeAt">When <see cref="MappingPreviewGrid.KnownCells"/> last changed; the scan is standing still after it.</param>
public sealed record MappingPreviewFrame(byte[] Png, int Width, int Height, DateTimeOffset CapturedAt, DateTimeOffset ReceivedAt,
    MappingPreviewGrid? Grid = null, MappingRobotPose? Pose = null, DateTimeOffset? LastMapChangeAt = null);

/// <summary>
/// The grid behind a preview PNG. Cell (cx, cy) of the grid, row 0 at the bottom, is pixel (cx / CellsPerPixel,
/// imageHeight - cy / CellsPerPixel) of the PNG, whose top row is the top of the map; a map point (x, y) is cell
/// ((x - OriginX) / Resolution, (y - OriginY) / Resolution). KnownCells counts cells that are not unknown (-1).
/// </summary>
public sealed record MappingPreviewGrid(int Width, int Height, double Resolution, double OriginX, double OriginY, int CellsPerPixel, int KnownCells);

/// <summary>map → base TF at the frame: metres and yaw in radians (counter-clockwise from the map x axis).</summary>
public sealed record MappingRobotPose(double X, double Y, double Yaw);
