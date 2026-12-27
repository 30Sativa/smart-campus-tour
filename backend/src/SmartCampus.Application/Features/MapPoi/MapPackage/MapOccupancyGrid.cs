using System.Globalization;
using FluentValidation;
using FluentValidation.Results;
using SmartCampus.Application.Features.MapPoi.Common;

namespace SmartCampus.Application.Features.MapPoi.MapPackage;

internal static class MapOccupancyGrid
{
    public static void EnsureFreePosition(ValidatedMapPackage map, decimal x, decimal y, decimal yaw)
    {
        if (yaw is < -3.141593m or > 3.141593m)
            throw Invalid("yaw", "POI yaw must be in radians from -π through π in the map frame.");

        var metadata = map.Metadata;
        var widthMeters = metadata.ImageWidth * metadata.Resolution;
        var heightMeters = metadata.ImageHeight * metadata.Resolution;
        var columnPosition = (x - metadata.OriginX) / metadata.Resolution;
        var rowFromBottom = (y - metadata.OriginY) / metadata.Resolution;
        if (columnPosition < 0 || rowFromBottom < 0 || columnPosition >= metadata.ImageWidth || rowFromBottom >= metadata.ImageHeight ||
            x >= metadata.OriginX + widthMeters || y >= metadata.OriginY + heightMeters)
            throw Invalid("position", "POI coordinates must fall inside the selected map version.");

        var column = (int)decimal.Floor(columnPosition);
        var row = metadata.ImageHeight - 1 - (int)decimal.Floor(rowFromBottom);
        var occupancy = Occupancy(metadata, map.Pixels[(row * metadata.ImageWidth) + column]);
        if (occupancy >= metadata.OccupiedThreshold)
            throw Invalid("position", "POI coordinates land in an occupied cell.");
        if (occupancy >= metadata.FreeThreshold)
            throw Invalid("position", "POI coordinates land in an unknown occupancy cell.");
    }

    public static void EnsureClearPosition(ValidatedMapPackage map, decimal x, decimal y, decimal yaw, decimal clearanceMeters)
    {
        EnsureFreePosition(map, x, y, yaw);

        var metadata = map.Metadata;
        var resolution = metadata.Resolution;
        // Whatever lies past a map edge is not free, and it is nearest straight along the axis.
        if (x - metadata.OriginX <= clearanceMeters || y - metadata.OriginY <= clearanceMeters ||
            metadata.OriginX + metadata.ImageWidth * resolution - x <= clearanceMeters ||
            metadata.OriginY + metadata.ImageHeight * resolution - y <= clearanceMeters)
            throw TooClose(clearanceMeters);

        var firstColumn = Math.Max(0, (int)decimal.Ceiling((x - clearanceMeters - metadata.OriginX) / resolution) - 1);
        var lastColumn = Math.Min(metadata.ImageWidth - 1, (int)decimal.Floor((x + clearanceMeters - metadata.OriginX) / resolution));
        var firstRow = Math.Max(0, (int)decimal.Ceiling((y - clearanceMeters - metadata.OriginY) / resolution) - 1);
        var lastRow = Math.Min(metadata.ImageHeight - 1, (int)decimal.Floor((y + clearanceMeters - metadata.OriginY) / resolution));
        var freePixel = new bool[256];
        for (var value = 0; value < freePixel.Length; value++)
            freePixel[value] = Occupancy(metadata, (byte)value) < metadata.FreeThreshold;

        var radiusSquared = clearanceMeters * clearanceMeters;
        for (var rowFromBottom = firstRow; rowFromBottom <= lastRow; rowFromBottom++)
        {
            var rowOffset = (metadata.ImageHeight - 1 - rowFromBottom) * metadata.ImageWidth;
            for (var column = firstColumn; column <= lastColumn; column++)
            {
                if (freePixel[map.Pixels[rowOffset + column]]) continue;
                var dx = DistanceToCell(x, metadata.OriginX, column, resolution);
                var dy = DistanceToCell(y, metadata.OriginY, rowFromBottom, resolution);
                if (dx * dx + dy * dy <= radiusSquared) throw TooClose(clearanceMeters);
            }
        }
    }

    private static decimal DistanceToCell(decimal position, decimal origin, int cell, decimal resolution)
    {
        var low = origin + cell * resolution;
        return Math.Max(0m, Math.Max(low - position, position - (low + resolution)));
    }

    private static decimal Occupancy(MapPackageMetadata metadata, byte pixel)
    {
        var gray = pixel / 255m;
        return metadata.Negate ? gray : 1m - gray;
    }

    private static ValidationException Invalid(string field, string message) =>
        new([new ValidationFailure(field, message)]);

    private static ValidationException TooClose(decimal clearanceMeters)
    {
        var radius = clearanceMeters.ToString("0.00", CultureInfo.InvariantCulture).Replace('.', ',');
        return new([new ValidationFailure("position", $"Điểm quá sát vật cản (cần trống bán kính {radius} m).")
        {
            ErrorCode = MapPoiErrorCodes.PoseClearanceInsufficient
        }]);
    }
}
