namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetMappingPreviewGrid(int Width, int Height, double Resolution, double OriginX, double OriginY, int CellsPerPixel,
    int KnownCells);
