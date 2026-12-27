using System.Text.Json;

namespace SmartCampus.Application.Features.Tours.VideoMode;

public static class TourFallbackVideoPoi
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static FallbackVideoPoiData? Parse(string? dataJson) =>
        dataJson is null ? null : JsonSerializer.Deserialize<FallbackVideoPoiData>(dataJson, Json);

    public static string Data(Guid revisionStopId) => JsonSerializer.Serialize(new FallbackVideoPoiData(revisionStopId), Json);
}
