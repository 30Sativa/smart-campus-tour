using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.Routes.Commands.CancelRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Commands.StartRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Queries.GetRouteLegEvidence;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionRobotTestRuns;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Api.Controllers;

/// <summary>ADR-0098: route test runs by the real robot and the cumulative leg evidence (Technical Staff).</summary>
[ApiController]
[Route("api/technical")]
[Authorize(Roles = ApplicationRoles.TechnicalStaff)]
public sealed class RouteRobotTestController(ISender sender) : ControllerBase
{
    [HttpGet("route-revisions/{id:guid}/test-runs")]
    public async Task<ActionResult<BaseResponse<RouteRevisionRobotTestRunsView>>> ListRevisionTestRuns(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListRouteRevisionRobotTestRunsQuery(id), ct), "Route test runs retrieved."));

    [HttpPost("route-revisions/{id:guid}/test-runs")]
    public async Task<ActionResult<BaseResponse<RouteRobotTestRunView>>> StartTestRun(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new StartRouteRobotTestRunCommand(id, User.GetRequiredUserId()), ct), "Route test run started."));

    [HttpGet("route-test-runs/{runId:guid}")]
    public async Task<ActionResult<BaseResponse<RouteRobotTestRunView>>> GetTestRun(Guid runId, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetRouteRobotTestRunQuery(runId), ct), "Route test run retrieved."));

    [HttpPost("route-test-runs/{runId:guid}/cancel")]
    public async Task<ActionResult<BaseResponse<RouteRobotTestRunView>>> CancelTestRun(Guid runId, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new CancelRouteRobotTestRunCommand(runId, User.GetRequiredUserId()), ct), "Route test run cancelled."));

    [HttpGet("route-revisions/{id:guid}/leg-evidence")]
    public async Task<ActionResult<BaseResponse<RouteLegEvidenceView>>> LegEvidence(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetRouteLegEvidenceQuery(id), ct), "Route leg evidence retrieved."));
}
