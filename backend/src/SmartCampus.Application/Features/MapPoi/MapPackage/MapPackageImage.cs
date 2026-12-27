using System.IO.Compression;

namespace SmartCampus.Application.Features.MapPoi.MapPackage;

/// <summary>ADR-0099: the PGM file of a stored, already validated map package, without its YAML or the ZIP.</summary>
public static class MapPackageImage
{
    private const int MaxRasterBytes = 33_554_432;

    /// <summary>The bytes of the root-level entry named by the YAML; null when the package does not hold it.</summary>
    public static byte[]? ReadPgm(byte[] packageBytes, string imageFileName)
    {
        if (packageBytes.Length == 0 || string.IsNullOrWhiteSpace(imageFileName)) return null;
        try
        {
            using var archive = new ZipArchive(new MemoryStream(packageBytes, writable: false), ZipArchiveMode.Read);
            var entry = archive.Entries.FirstOrDefault(item =>
                string.Equals(item.FullName, imageFileName, StringComparison.OrdinalIgnoreCase));
            if (entry is null || entry.Length is <= 0 or > MaxRasterBytes) return null;
            using var input = entry.Open();
            using var output = new MemoryStream((int)entry.Length);
            input.CopyTo(output);
            return output.Length == entry.Length ? output.ToArray() : null;
        }
        catch (InvalidDataException)
        {
            return null;
        }
    }
}
