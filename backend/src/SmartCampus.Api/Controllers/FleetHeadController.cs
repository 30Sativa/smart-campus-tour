using System.Text.Json.Serialization;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Features.FleetHead;
using SmartCampus.Application.Features.FleetHead.Commands.PollHeadCommands;
using SmartCampus.Application.Features.FleetHead.Queries.GetRobotHeadPois;

namespace SmartCampus.Api.Controllers;

/// <summary>
/// docs/contracts/fleet-head/v1 (ADR-0045): the robot long-polls the Operator's head commands, and reads its POIs with
/// their camera presets so it can turn the head by itself when Nav2 reaches one.
/// </summary>
[ApiController]
[Route("api/fleet/head/v1")]
[Authorize(AuthenticationSchemes = FleetRobotAuthentication.Scheme)]
public sealed class FleetHeadController(ISender sender) : ControllerBase
{
    [HttpPost("poll")]
    [RequestSizeLimit(4 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetHead)]
    public async Task<ActionResult<BaseResponse<FleetHeadPollResponse>>> Poll([FromBody] FleetHeadPollRequest request, CancellationToken ct)
    {
        HeadPollBatch batch;
        try
        {
            batch = await sender.Send(new PollHeadCommands(HttpContext.GetRequiredRobotCode(), request.Epoch, request.AfterSeq, request.WaitMs,
                request.Head is { } head
                    ? new HeadStateReport(head.State, head.Referenced, head.PanDeg, head.TiltDeg, head.ObservedAt)
                    : null), ct);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // The robot dropped the connection while the poll waited; nobody reads this response.
            return new EmptyResult();
        }

        return Ok(BaseResponse.Ok(
            new FleetHeadPollResponse(batch.Epoch, batch.Commands.Select(Wire).ToArray()),
            batch.Commands.Count == 0 ? "No head command." : "Head commands."));
    }

    /// <summary>The robot's POIs and camera presets, and whether it may turn the head by itself (<c>autoMotion</c>).</summary>
    [HttpGet("pois")]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetHead)]
    public async Task<ActionResult<BaseResponse<RobotHeadPois>>> Pois(CancellationToken ct)
    {
        var pois = await sender.Send(new GetRobotHeadPoisQuery(HttpContext.GetRequiredRobotCode()), ct);
        var message = pois.Source switch
        {
            RobotHeadPoiSources.Tour => "POIs of the running Tour.",
            RobotHeadPoiSources.Map => "Verified POIs on the robot's map.",
            _ => "No POIs for this robot."
        };
        return Ok(BaseResponse.Ok(pois, message));
    }

    private static FleetHeadWireCommand Wire(HeadCommand command) => new(command.Seq, command.Kind, command.IssuedAt,
        command.PanSteps, command.TiltSteps, command.PanDir, command.TiltDir, command.PanDeg, command.TiltDeg, command.TtlMs,
        command.SweepDeg);
}

public sealed record FleetHeadPollRequest(Guid? Epoch, long AfterSeq, int WaitMs, FleetHeadStateRequest? Head);

public sealed record FleetHeadStateRequest(string State, bool Referenced, double? PanDeg, double? TiltDeg, DateTimeOffset? ObservedAt);

public sealed record FleetHeadPollResponse(Guid Epoch, FleetHeadWireCommand[] Commands);

/// <summary>Only the fields of the command's kind appear on the wire.</summary>
public sealed record FleetHeadWireCommand(
    long Seq,
    string Kind,
    DateTimeOffset IssuedAt,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? PanSteps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TiltSteps,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? PanDir,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TiltDir,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? PanDeg,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? TiltDeg,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? TtlMs,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? SweepDeg);
