using System.Globalization;
using System.IO.Compression;
using System.Text;
using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ExtractedMapPackage(byte[] CleanPackageBytes, string? AreaKey, int? FromVersion);

/// <summary>Stamps browser-downloaded map packages with origin metadata and strips/verifies it on upload.</summary>
public static class MapPackageStamp
{
    public const string AreaKeyField = "campustour_area";
    public const string FromVersionField = "campustour_from_version";
    private const int MaxYamlBytes = 64 * 1024;
    private static readonly DateTimeOffset FixedEntryTimestamp = new(2020, 1, 1, 0, 0, 0, TimeSpan.Zero);

    public static byte[] Stamp(ReadOnlyMemory<byte> originalZipBytes, string areaKey, int versionNumber)
    {
        var (yamlName, yamlBytes, otherName, otherBytes) = ReadTwoEntryPackage(originalZipBytes);
        var yamlText = Encoding.UTF8.GetString(yamlBytes);
        var keptLines = new List<string>();
        foreach (var rawLine in yamlText.Split('\n'))
        {
            var line = rawLine.TrimEnd('\r');
            if (TryParseYamlProperty(line, out var key, out _) &&
                (string.Equals(key, AreaKeyField, StringComparison.Ordinal) ||
                 string.Equals(key, FromVersionField, StringComparison.Ordinal)))
            {
                continue;
            }
            keptLines.Add(line);
        }

        while (keptLines.Count > 0 && keptLines[^1].Length == 0)
            keptLines.RemoveAt(keptLines.Count - 1);

        var sb = new StringBuilder();
        foreach (var line in keptLines)
            sb.Append(line).Append('\n');
        sb.Append(AreaKeyField).Append(": ").Append(areaKey).Append('\n');
        sb.Append(FromVersionField).Append(": ").Append(versionNumber.ToString(CultureInfo.InvariantCulture)).Append('\n');

        return WriteDeterministicZip((yamlName, Encoding.UTF8.GetBytes(sb.ToString())), (otherName, otherBytes));
    }

    public static ExtractedMapPackage ExtractAndStrip(ReadOnlyMemory<byte> uploadedZipBytes)
    {
        var (yamlName, yamlBytes, otherName, otherBytes) = ReadTwoEntryPackage(uploadedZipBytes);
        var yamlText = Encoding.UTF8.GetString(yamlBytes);

        string? areaKey = null;
        var seenAreaKey = false;
        int? fromVersion = null;
        var seenFromVersion = false;
        var hasCampusTourTag = false;
        var keptLines = new List<string>();

        foreach (var rawLine in yamlText.Split('\n'))
        {
            var line = rawLine.TrimEnd('\r');
            if (TryParseYamlProperty(line, out var key, out var value))
            {
                if (string.Equals(key, AreaKeyField, StringComparison.Ordinal))
                {
                    if (seenAreaKey)
                        throw Invalid("metadata", $"The ROS map YAML property '{AreaKeyField}' is duplicated.");
                    seenAreaKey = true;
                    areaKey = string.IsNullOrWhiteSpace(value) ? null : value.Trim();
                    hasCampusTourTag = true;
                    continue;
                }

                if (string.Equals(key, FromVersionField, StringComparison.Ordinal))
                {
                    if (seenFromVersion)
                        throw Invalid("metadata", $"The ROS map YAML property '{FromVersionField}' is duplicated.");
                    seenFromVersion = true;
                    if (!int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out var parsed) || parsed < 1)
                        throw Invalid("metadata", $"The ROS map YAML property '{FromVersionField}' must be a positive integer.");
                    fromVersion = parsed;
                    hasCampusTourTag = true;
                    continue;
                }

                if (key.StartsWith("campustour_", StringComparison.Ordinal))
                {
                    hasCampusTourTag = true;
                    continue;
                }
            }

            keptLines.Add(line);
        }

        if (!hasCampusTourTag)
            return new ExtractedMapPackage(uploadedZipBytes.ToArray(), null, null);

        while (keptLines.Count > 0 && keptLines[^1].Length == 0)
            keptLines.RemoveAt(keptLines.Count - 1);

        var sb = new StringBuilder();
        foreach (var line in keptLines)
            sb.Append(line).Append('\n');

        var cleanZip = WriteDeterministicZip((yamlName, Encoding.UTF8.GetBytes(sb.ToString())), (otherName, otherBytes));
        return new ExtractedMapPackage(cleanZip, areaKey, fromVersion);
    }

    private static (string YamlName, byte[] YamlBytes, string OtherName, byte[] OtherBytes) ReadTwoEntryPackage(
        ReadOnlyMemory<byte> package)
    {
        if (package.Length is <= 0 or > MapPackageValidator.MaxPackageBytes)
            throw Invalid("package", $"Map package must be between 1 byte and {MapPackageValidator.MaxPackageBytes} bytes.");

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
                if (entry.Length > MapPackageValidator.MaxPackageBytes || entry.CompressedLength > MapPackageValidator.MaxPackageBytes)
                    throw Invalid("package", "A map package entry exceeds the supported size limit.");
            }

            var yamlEntries = files.Values.Where(IsYamlEntry).ToArray();
            if (yamlEntries.Length != 1)
                throw Invalid("package", "A map package must contain exactly one ROS map YAML file.");

            var yamlEntry = yamlEntries[0];
            var otherEntry = files.Values.First(e => !ReferenceEquals(e, yamlEntry));
            var yamlBytes = ReadBounded(yamlEntry, MaxYamlBytes);
            var otherBytes = ReadBounded(otherEntry, MapPackageValidator.MaxPackageBytes);
            return (yamlEntry.Name, yamlBytes, otherEntry.Name, otherBytes);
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

    private static byte[] WriteDeterministicZip((string Name, byte[] Bytes) first, (string Name, byte[] Bytes) second)
    {
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, bytes) in new[] { first, second })
            {
                var entry = archive.CreateEntry(name);
                entry.LastWriteTime = FixedEntryTimestamp;
                using var output = entry.Open();
                output.Write(bytes);
            }
        }
        return stream.ToArray();
    }

    private static bool IsYamlEntry(ZipArchiveEntry entry) =>
        entry.Name.EndsWith(".yaml", StringComparison.OrdinalIgnoreCase) ||
        entry.Name.EndsWith(".yml", StringComparison.OrdinalIgnoreCase);

    private static bool TryParseYamlProperty(string rawLine, out string key, out string value)
    {
        var line = rawLine.Trim();
        if (line.Length == 0 || line.StartsWith('#'))
        {
            key = string.Empty;
            value = string.Empty;
            return false;
        }

        var separator = line.IndexOf(':');
        if (separator <= 0)
        {
            key = string.Empty;
            value = string.Empty;
            return false;
        }

        key = line[..separator].Trim();
        var rawValue = line[(separator + 1)..].Split('#', 2)[0].Trim();
        value = Unquote(rawValue);
        return true;
    }

    private static string Unquote(string value) => value.Length >= 2 &&
        ((value[0] == '"' && value[^1] == '"') || (value[0] == '\'' && value[^1] == '\''))
            ? value[1..^1]
            : value;

    private static byte[] ReadBounded(ZipArchiveEntry entry, int maxBytes)
    {
        if (entry.Length > maxBytes)
            throw Invalid("package", "A map package entry exceeds the supported size limit.");
        using var input = entry.Open();
        using var output = new MemoryStream((int)entry.Length);
        var buffer = new byte[8192];
        int read;
        while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
        {
            if (output.Length + read > maxBytes)
                throw Invalid("package", "A map package entry exceeds the supported size limit.");
            output.Write(buffer, 0, read);
        }
        return output.ToArray();
    }

    private static ValidationException Invalid(string field, string message) =>
        new([new ValidationFailure(field, message)]);
}
