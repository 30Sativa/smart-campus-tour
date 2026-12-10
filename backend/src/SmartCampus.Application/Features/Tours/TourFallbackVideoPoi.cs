using System.Text.Json;
using FluentValidation;
using FluentValidation.Results;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

public static class TourFallbackVideoPoi
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static FallbackVideoPoiData? Parse(string? dataJson) =>
        dataJson is null ? null : JsonSerializer.Deserialize<FallbackVideoPoiData>(dataJson, Json);

    public static string Data(Guid revisionStopId) => JsonSerializer.Serialize(new FallbackVideoPoiData(revisionStopId), Json);
}
