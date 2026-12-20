using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public static class MapModelCodes
{
    public const string UploadUnavailable = "MAP_MODEL_UPLOAD_UNAVAILABLE";
    public const string LandmarksInvalid = "MAP_MODEL_LANDMARKS_INVALID";
    public const string UrlInvalid = "MAP_MODEL_URL_INVALID";
    public const string SavedAudit = "MAP_MODEL_SAVED";
    public const string RemovedAudit = "MAP_MODEL_REMOVED";
}

/// <summary>
/// ADR-0100: a 3D model (.glb) for one map version, uploaded by the browser straight to Cloudinary under
/// <c>smartcampus/map-models/{uploadId:N}</c> with a backend signature. The backend never receives the model bytes; the
/// saved record keeps the delivery URL, the SHA-256 the browser computed and the similarity fit.
/// </summary>
public static partial class MapVersionModels
{
    public const string Folder = "smartcampus/map-models/";

    public const string Identity = "IDENTITY";
    public const string Landmarks = "LANDMARKS";

    /// <summary>Cloudinary's Free plan image limit; also CK_MapVersionModels_Size.</summary>
    public const int MaxBytes = 10 * 1024 * 1024;

    /// <summary>The download budget of <c>web/docs/digital-twin-performance.md</c>: above it the page warns but accepts.</summary>
    public const int BudgetBytes = 4 * 1024 * 1024;

    /// <summary>v1.43: how far the Technical page may lift or lower the scan on the model, in metres.</summary>
    public const double MaxZ0Meters = 50;

    public const string AllowedFormats = "glb";

    public static string PublicIdFor(Guid uploadId) => $"{Folder}{uploadId:N}";

    public static string StoredUrl(string cloudName, string publicId) => $"https://res.cloudinary.com/{cloudName}/image/upload/{publicId}";

    /// <summary>True only for a <see cref="StoredUrl"/> in this cloud's map model folder (any uploader, so a model can be reused).</summary>
    public static bool IsStoredUrl(string cloudName, string? url)
    {
        var match = StoredUrlPattern().Match(url ?? string.Empty);
        return match.Success && string.Equals(match.Groups["cloud"].Value, cloudName, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>The fields of one signed upload of a new model, valid for about an hour (Cloudinary's limit).</summary>
    public static Dictionary<string, string> UploadFields(CloudinarySettings settings, string publicId, DateTimeOffset now)
    {
        var signed = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["allowed_formats"] = AllowedFormats,
            ["public_id"] = publicId,
            ["timestamp"] = now.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture),
        };
        return new Dictionary<string, string>(signed, StringComparer.Ordinal)
        {
            ["api_key"] = settings.ApiKey!,
            ["signature"] = FallbackVideoAssets.UploadSignature(signed, settings.ApiSecret!),
        };
    }

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static string? WriteLandmarks(IReadOnlyList<MapModelLandmark>? landmarks) =>
        landmarks is null || landmarks.Count == 0 ? null : JsonSerializer.Serialize(landmarks, Json);

    public static IReadOnlyList<MapModelLandmark>? ReadLandmarks(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return null;
        try
        {
            return JsonSerializer.Deserialize<MapModelLandmark[]>(json, Json);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    public static MapVersionModelView ToView(MapVersionModel model) => new(model.Id, model.MapVersionId, model.ModelUrl,
        Convert.ToHexString(model.ModelSha256).ToLowerInvariant(), model.SizeBytes, model.FitMethod, model.Theta, model.Scale,
        model.X0, model.Y0, ReadLandmarks(model.LandmarksJson), model.MedianResidualMeters, model.MaxResidualMeters, model.UploadedAt, model.Z0);

    [GeneratedRegex(@"^https://res\.cloudinary\.com/(?<cloud>[A-Za-z][A-Za-z0-9-]{1,127})/image/upload/smartcampus/map-models/[0-9a-f]{32}$")]
    private static partial Regex StoredUrlPattern();
}
