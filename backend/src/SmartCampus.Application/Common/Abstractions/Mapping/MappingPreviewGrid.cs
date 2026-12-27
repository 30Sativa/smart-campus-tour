namespace SmartCampus.Application.Common.Abstractions.Mapping;

/// <summary>
/// The grid behind a preview PNG. Cell (cx, cy) of the grid, row 0 at the bottom, is pixel (cx / CellsPerPixel,
/// imageHeight - cy / CellsPerPixel) of the PNG, whose top row is the top of the map; a map point (x, y) is cell
/// ((x - OriginX) / Resolution, (y - OriginY) / Resolution). KnownCells counts cells that are not unknown (-1).
/// </summary>
public sealed record MappingPreviewGrid(int Width, int Height, double Resolution, double OriginX, double OriginY, int CellsPerPixel, int KnownCells);
