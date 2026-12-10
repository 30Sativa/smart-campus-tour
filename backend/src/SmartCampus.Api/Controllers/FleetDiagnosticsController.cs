using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api/fleet/v1/diagnostics")]
[Authorize(AuthenticationSchemes = FleetRobotAuthentication.Scheme)]
public sealed class FleetDiagnosticsController(ISender sender) : ControllerBase
{
    [HttpPost]
    [RequestSizeLimit(32 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetSync)]
    public async Task<ActionResult<BaseResponse<IngestRobotDiagnosticsResult>>> ReportDiagnostics(
        [FromBody] RobotDiagnosticsReport request,
        CancellationToken cancellationToken)
    {
        var proof = HttpContext.GetRequiredProof();
        var result = await sender.Send(new IngestRobotDiagnostics(proof.Identity, request), cancellationToken);
        return Ok(BaseResponse.Ok(result, "Robot diagnostics ingested successfully."));
    }
}
