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

/// <summary>ADR-0052: the robot's Quest stream service asks whether anyone needs its camera now.</summary>
[ApiController]
[Route("api/fleet/camera/v1")]
[Authorize(AuthenticationSchemes = FleetRobotAuthentication.Scheme)]
public sealed class FleetCameraController(ISender sender) : ControllerBase
{
    /// <summary>
    /// Optional body <c>{headset: {connection, batteryPercent, charging, stream, screen}}</c> (ADR-0056); an older
    /// quest-stream sends none. The answer may carry one Staff wake/sleep press for the headset (ADR-0056 addendum).
    /// </summary>
    [HttpPost("poll")]
    [RequestSizeLimit(1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetSync)]
    public async Task<ActionResult<BaseResponse<CameraDemand>>> Poll(
        [FromBody(EmptyBodyBehavior = EmptyBodyBehavior.Allow)] FleetCameraPollRequest? request, CancellationToken ct)
    {
        var headset = request?.Headset is { } h
            ? HeadsetReports.Normalise(h.Connection, h.BatteryPercent, h.Charging, h.Stream, h.Screen)
            : null;
        return Ok(BaseResponse.Ok(
            await sender.Send(new PollCameraDemand(HttpContext.GetRequiredRobotCode(), headset), ct),
            "Camera demand."));
    }
}

public sealed record FleetCameraPollRequest(FleetHeadsetReport? Headset);

/// <summary>The headset as quest-stream read it; every field is optional and normalised by the backend.</summary>
public sealed record FleetHeadsetReport(string? Connection, int? BatteryPercent, bool? Charging, string? Stream,
    string? Screen = null);
