using System.IO.Compression;
using System.Security.Cryptography;
using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record MapPackageMetadata(
    string ImageFileName,
    int ImageWidth,
    int ImageHeight,
    decimal Resolution,
    decimal OriginX,
    decimal OriginY,
    decimal OriginYaw,
    bool Negate,
    decimal OccupiedThreshold,
    decimal FreeThreshold,
    string FrameId);

public sealed record ValidatedMapPackage(MapPackageMetadata Metadata, byte[] Pixels, byte[] Sha256, string YamlFileName);

/// <summary>Accepts the bounded ROS map-server format used in robot/robot_maps.</summary>
public static class MapPackageValidator
{
    public const int MaxPackageBytes = 33_554_432;
    private const int MaxRasterBytes = 33_554_432;
    private const int MaxDimension = 8_192;

    public static ValidatedMapPackage Validate(ReadOnlyMemory<byte> package)
    {
        if (package.Length is <= 0 or > MaxPackageBytes)
            throw Invalid("package", $"Map package must be between 1 byte and {MaxPackageBytes} bytes.");

        try
        {
            using var stream = new MemoryStream(package.ToArray(), writable: false);
            using var archive = new ZipArchive(stream, ZipArchiveMode.Read, leaveOpen: false);
            if (archive.Entries.Count != 2)
                throw Invalid("package", "A map package must contain one root-level ROS YAML file and its referenced PGM image only.");

            var files = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
            foreach (var entry in archive.Entries)
            {
                var path = entry.FullName;
                if (string.IsNullOrWhiteSpace(path) || path.Contains('/') || path.Contains('\\') ||
                    path is "." or ".." || entry.Name != path || entry.Length <= 0 ||
                    !files.TryAdd(path, entry))
                    throw Invalid("package", "Map package paths must be unique root-level filenames without directories.");
                if (entry.Length > MaxRasterBytes || entry.CompressedLength > MaxPackageBytes)
                    throw Invalid("package", "A map package entry exceeds the supported size limit.");
            }

            var yamlEntries = files.Values.Where(entry =>
                entry.Name.EndsWith(".yaml", StringComparison.OrdinalIgnoreCase) ||
                entry.Name.EndsWith(".yml", StringComparison.OrdinalIgnoreCase)).ToArray();
            if (yamlEntries.Length != 1)
                throw Invalid("package", "A map package must contain exactly one ROS map YAML file.");
            var yamlEntry = yamlEntries[0];

            var metadata = RosMapYamlParser.Parse(ReadBounded(yamlEntry, 64 * 1024));
            if (!files.TryGetValue(metadata.ImageFileName, out var imageEntry) ||
                !imageEntry.Name.EndsWith(".pgm", StringComparison.OrdinalIgnoreCase))
                throw Invalid("image", "The YAML image must name the root-level PGM file in this package.");

            var pixels = PgmImageParser.Parse(ReadBounded(imageEntry, MaxRasterBytes), out var width, out var height);
            if (width is <= 0 or > MaxDimension || height is <= 0 or > MaxDimension || (long)width * height > PgmImageParser.MaxPixels)
                throw Invalid("image", "The raster dimensions exceed the supported maximum of 8192 per side and 32 million pixels.");

            metadata = metadata with { ImageWidth = width, ImageHeight = height };
            return new ValidatedMapPackage(metadata, pixels, SHA256.HashData(package.Span), yamlEntry.Name);
        }
        catch (ValidationException)
        {
            throw;
        }
        catch (InvalidDataException exception)
        {
            throw Invalid("package", $"Map package is not a valid ZIP/PGM package: {exception.Message}");
        }
        catch (IOException exception)
        {
            throw Invalid("package", $"Map package could not be read: {exception.Message}");
        }
    }

    public static void EnsureFreePosition(ValidatedMapPackage map, decimal x, decimal y, decimal yaw) =>
        MapOccupancyGrid.EnsureFreePosition(map, x, y, yaw);

    public static void EnsureClearPosition(ValidatedMapPackage map, decimal x, decimal y, decimal yaw, decimal clearanceMeters) =>
        MapOccupancyGrid.EnsureClearPosition(map, x, y, yaw, clearanceMeters);

    private static byte[] ReadBounded(ZipArchiveEntry entry, int maxBytes)
    {
        if (entry.Length > maxBytes) throw Invalid("package", "A map package entry exceeds the supported size limit.");
        using var input = entry.Open();
        using var output = new MemoryStream((int)entry.Length);
        var buffer = new byte[8192];
        int read;
        while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
        {
            if (output.Length + read > maxBytes) throw Invalid("package", "A map package entry exceeds the supported size limit.");
            output.Write(buffer, 0, read);
        }
        return output.ToArray();
    }

    private static ValidationException Invalid(string field, string message) =>
        new([new ValidationFailure(field, message)]);
}
