namespace SmartCampus.Application.Common.Abstractions.Mapping;

/// <param name="Grid">The OccupancyGrid the PNG was drawn from, when the robot sent it (older bridges do not).</param>
/// <param name="Pose">The robot in the map frame when the frame was drawn, or null (no TF, or an older bridge).</param>
/// <param name="LastMapChangeAt">When <see cref="MappingPreviewGrid.KnownCells"/> last changed; the scan is standing still after it.</param>
public sealed record MappingPreviewFrame(byte[] Png, int Width, int Height, DateTimeOffset CapturedAt, DateTimeOffset ReceivedAt,
    MappingPreviewGrid? Grid = null, MappingRobotPose? Pose = null, DateTimeOffset? LastMapChangeAt = null);
