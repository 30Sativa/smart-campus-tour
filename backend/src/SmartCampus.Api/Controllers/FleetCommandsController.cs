using FluentValidation;
using FluentValidation.Results;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.FleetSync.Commands.ConfirmConnectionOnPoll;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Tours.Commands.PollRobotCommand;
using SmartCampus.Application.Features.Tours.Commands.ReportCommandResult;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Api.Controllers;

/// <summary>docs/contracts/fleet-commands/v1. Same robot scheme and rate-limit policy as Fleet Sync, whose wire stays telemetry-only.</summary>
[ApiController]
[Route("api/fleet/commands/v1")]
[Authorize(AuthenticationSchemes = FleetRobotAuthentication.Scheme)]
public sealed class FleetCommandsController(ISender sender, FleetCommandSettings settings) : ControllerBase
{
    [HttpPost("poll")]
    [RequestSizeLimit(4 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetSync)]
    public async Task<ActionResult<BaseResponse<FleetCommandPollResponse>>> Poll([FromBody] FleetCommandPollRequest request, CancellationToken ct)
    {
        var proof = HttpContext.GetRequiredProof();
        // ADR-0092: a robot without a map is never accepted by Fleet Sync; its poll with the current key confirms it.
        if (!proof.HasConfirmedConnection)
            await sender.Send(new ConfirmFleetConnectionOnPoll(proof.Identity.RobotCode, proof.VerifiedCredentialHash), ct);
        var result = await sender.Send(new PollRobotCommandCommand(HttpContext.GetRequiredRobotCode(), request.StreamId), ct);
        return Ok(BaseResponse.Ok(
            new FleetCommandPollResponse(result.Command is { } command ? FleetCommandWire.For(command, result.Mapping, settings) : null),
            result.Command is null ? "No command." : "Current command."));
    }

    [HttpPost("{commandId:guid}/results")]
    [RequestSizeLimit(16 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetSync)]
    public async Task<ActionResult<BaseResponse<CommandResultAck>>> Results(Guid commandId, [FromBody] FleetCommandResultRequest request, CancellationToken ct)
    {
        if (request.CommandId != commandId)
            throw new ValidationException([new ValidationFailure("CommandId", "commandId must equal the path value.")]);
        // The pipeline commits before this returns, so the robot's acknowledgement always follows the stored result.
        var mapLoad = request.Payload is { } p
            ? new MapLoadResultPayload(p.MapVersionId, p.PackageSha256, p.MapKey, p.FrameId, p.NavRunning ?? p.NavUp, p.NavActive, p.LogTail)
            : null;
        var arrivedPose = request.ArrivedPose is { } pose
            ? new CommandArrivedPose(pose.X, pose.Y, pose.YawDeg, pose.FrameId, pose.MapVersionId)
            : null;
        var ack = await sender.Send(new ReportCommandResultCommand(HttpContext.GetRequiredRobotCode(), commandId, request.LegId, request.StreamId, request.Phase,
            request.Outcome, request.Reason, request.ReportedAt, mapLoad, arrivedPose), ct);
        return Ok(BaseResponse.Ok(ack, ack.Duplicate ? "Result already recorded." : "Result recorded."));
    }
}
