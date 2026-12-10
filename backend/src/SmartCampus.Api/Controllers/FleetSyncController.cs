using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Api.Hubs;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.SyncFleetTelemetry;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api/fleet/v1/sync")]
[Authorize(AuthenticationSchemes = FleetRobotAuthentication.Scheme)]
public sealed class FleetSyncController(
    ISender sender,
    FleetOperationsBroadcaster broadcaster) : ControllerBase
{
    [HttpPost]
    [RequestSizeLimit(16 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetSync)]
    public async Task<ActionResult<BaseResponse<FleetSyncResponse>>> Sync(
        [FromBody] FleetSyncRequest request,
        CancellationToken cancellationToken)
    {
        var proof = HttpContext.GetRequiredProof();
        var result = await sender.Send(new SyncFleetTelemetry(
            proof.Identity, request.ToReport(), proof.VerifiedCredentialHash,
            proof.IsConnectionConfirmedForCredential), cancellationToken);
        broadcaster.NotifyTelemetryUpdated();

        return Ok(BaseResponse.Ok(
            new FleetSyncResponse(true, result.Duplicate, result.ReceivedAt, []),
            result.Duplicate ? "Telemetry already reconciled." : "Telemetry reconciled."));
    }
}
