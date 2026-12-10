using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ModelBinding;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.FleetCamera;
using SmartCampus.Application.Features.FleetCamera.Commands.PollCameraDemand;

namespace SmartCampus.Api.Controllers;

/// <summary>The headset as quest-stream read it; every field is optional and normalised by the backend.</summary>
public sealed record FleetHeadsetReport(string? Connection, int? BatteryPercent, bool? Charging, string? Stream,
    string? Screen = null);
