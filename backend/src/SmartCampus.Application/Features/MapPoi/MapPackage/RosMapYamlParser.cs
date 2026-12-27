using System.Globalization;
using System.Text;
using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi.MapPackage;

internal static class RosMapYamlParser
{
    private static readonly string[] RequiredFields =
        ["image", "mode", "resolution", "origin", "negate", "occupied_thresh", "free_thresh"];

    public static MapPackageMetadata Parse(byte[] bytes)
    {
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var rawLine in Encoding.UTF8.GetString(bytes).Split('\n'))
        {
            var line = rawLine.Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            var separator = line.IndexOf(':');
            if (separator <= 0) throw Invalid("metadata", "Each ROS map YAML property must use key: value syntax.");
            var key = line[..separator].Trim();
            var value = StripComment(line[(separator + 1)..]).Trim();
            if (!values.TryAdd(key, Unquote(value)))
                throw Invalid("metadata", $"The ROS map YAML property '{key}' is duplicated.");
        }

        string Required(string key) => values.TryGetValue(key, out var value)
            ? value
            : throw Invalid("metadata", $"The ROS map YAML property '{key}' is required.");

        decimal Number(string key)
        {
            if (!decimal.TryParse(Required(key), NumberStyles.Float, CultureInfo.InvariantCulture, out var result))
                throw Invalid("metadata", $"The ROS map YAML property '{key}' must be numeric.");
            return result;
        }

        var image = Required("image");
        if (image.Length > 255 || image.Contains('/') || image.Contains('\\') || image is "." or ".." ||
            !image.EndsWith(".pgm", StringComparison.OrdinalIgnoreCase))
            throw Invalid("image", "The YAML image must be a safe root-level PGM filename.");
        if (!string.Equals(Required("mode"), "trinary", StringComparison.OrdinalIgnoreCase))
            throw Invalid("mode", "Only the repository's ROS map-server trinary mode is supported.");

        var originText = Required("origin").Trim();
        if (!originText.StartsWith('[') || !originText.EndsWith(']'))
            throw Invalid("origin", "Origin must be a three-number [x, y, yaw] array.");
        var originParts = originText[1..^1].Split(',', StringSplitOptions.TrimEntries);
        if (originParts.Length != 3 || originParts.Any(part =>
                !decimal.TryParse(part, NumberStyles.Float, CultureInfo.InvariantCulture, out _)))
            throw Invalid("origin", "Origin must be a three-number [x, y, yaw] array.");
        var origin = originParts.Select(part => decimal.Parse(part, CultureInfo.InvariantCulture)).ToArray();
        if (origin[2] != 0m)
            throw Invalid("origin", "Non-zero map origin yaw is not supported by the current Nav2 configuration.");

        var negateValue = Required("negate");
        if (negateValue is not ("0" or "1"))
            throw Invalid("negate", "Negate must be 0 or 1.");
        var resolution = Number("resolution");
        var occupied = Number("occupied_thresh");
        var free = Number("free_thresh");
        if (resolution is <= 0 or > 100 || occupied is < 0 or > 1 || free is < 0 or > 1 || free >= occupied)
            throw Invalid("metadata", "Resolution and occupancy thresholds are outside the supported ranges.");

        if (values.Keys.Except(RequiredFields, StringComparer.Ordinal).Any())
            throw Invalid("metadata", "The map package contains unsupported ROS map metadata fields.");

        return new MapPackageMetadata(image, 0, 0, resolution, origin[0], origin[1], origin[2],
            negateValue == "1", occupied, free, "map");
    }

    private static string StripComment(string value) => value.Split('#', 2)[0];

    private static string Unquote(string value) => value.Length >= 2 &&
        ((value[0] == '"' && value[^1] == '"') || (value[0] == '\'' && value[^1] == '\''))
            ? value[1..^1]
            : value;

    private static ValidationException Invalid(string field, string message) =>
        new([new ValidationFailure(field, message)]);
}
