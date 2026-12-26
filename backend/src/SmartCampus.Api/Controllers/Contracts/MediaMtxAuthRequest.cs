using System.Text.Json.Serialization;

namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>The body MediaMTX sends to <c>authHTTPAddress</c>; unknown fields are ignored.</summary>
public sealed record MediaMtxAuthRequest(
    [property: JsonPropertyName("user")] string? User,
    [property: JsonPropertyName("password")] string? Password,
    [property: JsonPropertyName("token")] string? Token,
    [property: JsonPropertyName("ip")] string? Ip,
    [property: JsonPropertyName("action")] string? Action,
    [property: JsonPropertyName("path")] string? Path,
    [property: JsonPropertyName("protocol")] string? Protocol,
    [property: JsonPropertyName("id")] string? Id,
    [property: JsonPropertyName("query")] string? Query);
