using SmartCampus.Application.Common.Abstractions.Mapping;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>
/// Where to draw the robot on the preview PNG: <see cref="Width"/>×<see cref="Height"/> pixels; the grid fields are null when
/// the bridge did not send them. A map point (x, y) is pixel ((x − OriginX) / Resolution / CellsPerPixel,
/// Height − (y − OriginY) / Resolution / CellsPerPixel), the PNG's top row being the top of the map.
/// </summary>
public sealed record MappingPreviewImageView(int Width, int Height, DateTimeOffset CapturedAt, int? GridWidth, int? GridHeight,
    double? OriginX, double? OriginY, int? CellsPerPixel)
{
    public static MappingPreviewImageView Of(MappingPreviewFrame frame) => new(frame.Width, frame.Height, frame.CapturedAt,
        frame.Grid?.Width, frame.Grid?.Height, frame.Grid?.OriginX, frame.Grid?.OriginY, frame.Grid?.CellsPerPixel);
}
