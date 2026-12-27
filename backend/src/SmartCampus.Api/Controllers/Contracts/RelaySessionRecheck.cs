using System.Text.Json.Serialization;

namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>One open WebRTC session as the reaper read it from the MediaMTX API.</summary>
public sealed record RelaySessionRecheck(
    [property: JsonPropertyName("path")] string? Path,
    [property: JsonPropertyName("query")] string? Query);
