using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.FleetHead;
using SmartCampus.Application.Features.FleetHead.Commands.SendHeadCommand;
using SmartCampus.Application.Features.FleetHead.Commands.SetTourHeadMode;
using SmartCampus.Application.Features.FleetHead.Queries.GetTourHeadStatus;

namespace SmartCampus.Api.Controllers;

/// <summary>ADR-0045: Operator robot-head controls for a running Tour.</summary>
[ApiController]
[Authorize(Roles = ApplicationRoles.Staff)]
[Route("api/staff/manage/tours/{id:guid}")]
public sealed class StaffTourHeadController(ISender sender) : ControllerBase
{
    /// <summary>ADR-0045: the Operator of a RUNNING Tour turns its robot's head. Queued is not executed.</summary>
    [HttpPost("head-commands")]
    [RequestSizeLimit(4 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetHead)]
    public async Task<ActionResult<BaseResponse<SendHeadCommandResult>>> QueueHeadCommand(
        Guid id, [FromBody] StaffHeadCommandRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(
            await sender.Send(new SendHeadCommand(id, User.GetRequiredUserId(), new HeadCommandSpec(
                request.Kind, request.PanSteps, request.TiltSteps, request.PanDir, request.TiltDir,
                request.PanDeg, request.TiltDeg, request.SweepDeg)), ct),
            "Head command queued."));

    /// <summary>ADR-0045 addendum: AUTO sweeps the head at every POI arrival, MANUAL only follows the buttons.</summary>
    [HttpPut("head-mode")]
    [RequestSizeLimit(1024)]
    public async Task<ActionResult<BaseResponse<TourHeadModeResult>>> SetHeadMode(
        Guid id, [FromBody] StaffHeadModeRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(
            await sender.Send(new SetTourHeadMode(id, User.GetRequiredUserId(), request.Mode), ct),
            "Head mode set."));

    [HttpGet("head")]
    public async Task<ActionResult<BaseResponse<TourHeadStatus>>> GetHeadStatus(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(
            await sender.Send(new GetTourHeadStatusQuery(id), ct),
            "Head status retrieved."));
}

/// <summary>Body of PUT /api/staff/manage/tours/{id}/head-mode: <c>AUTO</c> or <c>MANUAL</c>.</summary>
public sealed record StaffHeadModeRequest(string Mode);

/// <summary>Body of POST /api/staff/manage/tours/{id}/head-commands; only the fields of <see cref="Kind"/> may be set.</summary>
public sealed record StaffHeadCommandRequest(
    string Kind, int? PanSteps, int? TiltSteps, int? PanDir, int? TiltDir,
    double? PanDeg, double? TiltDeg, int? SweepDeg = null);
