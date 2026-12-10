using System.Text.Json.Serialization;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Application.Features.StreamRelay;

namespace SmartCampus.Api.Controllers;

/// <summary>One open WebRTC session as the reaper read it from the MediaMTX API.</summary>
public sealed record RelaySessionRecheck(
    [property: JsonPropertyName("path")] string? Path,
    [property: JsonPropertyName("query")] string? Query);
