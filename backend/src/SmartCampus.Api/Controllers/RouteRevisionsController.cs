using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.Routes.Commands.DeleteVersionedRoute;
using SmartCampus.Application.Features.Routes.Commands.ReturnRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.SetVersionedRouteAvailability;
using SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRerunQueue;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionQueue;
using SmartCampus.Application.Features.Routes.Queries.ListRouteScheduledTours;
using SmartCampus.Application.Features.Routes.Queries.ListRouteTestParticipants;
using SmartCampus.Application.Features.Routes.Queries.ListVersionedRoutes;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api")]
public sealed class RouteRevisionsController(ISender sender) : ControllerBase
{
    [HttpGet("routes")]
    [Authorize(Roles = ApplicationRoles.Staff + "," + ApplicationRoles.TechnicalStaff)]
    public async Task<IActionResult> List([FromQuery] string? search, [FromQuery] Guid? mapVersionId,
        [FromQuery] int page = 1, [FromQuery] int size = 20, [FromQuery] string sort = "name", [FromQuery] bool? isActive = null, CancellationToken ct = default)
    {
        var result = await sender.Send(new ListVersionedRoutesQuery(search, mapVersionId, page, size,
            string.IsNullOrWhiteSpace(sort) ? "name" : sort.Trim(), isActive), ct);
        return Ok(new PagedResponse<RouteRevisionView>
        {
            Success = true,
            Message = "Current versioned routes retrieved.",
            Data = result.Items,
            Pagination = new PaginationMetadata(result.Page, result.PageSize, result.TotalItems, result.TotalPages)
        });
    }

    [HttpPost("staff/routes")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<IActionResult> Create([FromBody] RouteRevisionDraftInput input, CancellationToken ct) =>
        Ok(new BaseResponse<RouteRevisionView> { Success = true, Message = "Route draft revision created.",
            Data = await sender.Send(new SaveRouteRevisionCommand(User.GetRequiredUserId(), null, input), ct) });

    [HttpPost("staff/routes/{routeId:guid}/revisions")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<IActionResult> Revise(Guid routeId, [FromBody] RouteRevisionDraftInput input, CancellationToken ct) =>
        Ok(new BaseResponse<RouteRevisionView> { Success = true, Message = "Route draft revision created.",
            Data = await sender.Send(new SaveRouteRevisionCommand(User.GetRequiredUserId(), routeId, input), ct) });

    [HttpPost("staff/routes/{routeId:guid}/revisions/{revisionId:guid}/submit")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<IActionResult> Submit(Guid routeId, Guid revisionId, [FromBody] RouteRevisionRequest request, CancellationToken ct) =>
        Ok(new BaseResponse<RouteRevisionView> { Success = true, Message = "Route revision submitted for manual technical testing.",
            Data = await sender.Send(new SubmitRouteRevisionCommand(User.GetRequiredUserId(), routeId, revisionId, request), ct) });

    [HttpGet("staff/routes/{routeId:guid}/scheduled-tours")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<IActionResult> ScheduledTours(Guid routeId, CancellationToken ct) =>
        Ok(new BaseResponse<IReadOnlyList<RouteScheduledTourView>> { Success = true, Message = "Scheduled Tours on this route retrieved.",
            Data = await sender.Send(new ListRouteScheduledToursQuery(routeId), ct) });

    [HttpPost("staff/routes/{routeId:guid}/deactivate")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<IActionResult> Deactivate(Guid routeId, [FromBody] RouteAvailabilityRequest request, CancellationToken ct) =>
        Ok(new BaseResponse<RouteAvailabilityResult> { Success = true, Message = "Route deactivated for new Tours.",
            Data = await sender.Send(new SetVersionedRouteAvailabilityCommand(User.GetRequiredUserId(), routeId, false, request), ct) });

    [HttpPost("staff/routes/{routeId:guid}/activate")]
    [Authorize(Roles = ApplicationRoles.Staff)]
    public async Task<IActionResult> Activate(Guid routeId, [FromBody] RouteAvailabilityRequest request, CancellationToken ct) =>
        Ok(new BaseResponse<RouteAvailabilityResult> { Success = true, Message = "Route activated for new Tours.",
            Data = await sender.Send(new SetVersionedRouteAvailabilityCommand(User.GetRequiredUserId(), routeId, true, request), ct) });

    /// <summary>
    /// ADR-0102: deletes a route for good while no Tour (any state) uses it or one of its revisions; 409 ROUTE_HAS_TOURS
    /// otherwise, naming up to three Tours in <c>errors.blockers</c>. Staff own routes; Technical Staff may delete too.
    /// </summary>
    [HttpDelete("technical/routes/{routeId:guid}")]
    [Authorize(Roles = ApplicationRoles.Staff + "," + ApplicationRoles.TechnicalStaff)]
    public async Task<IActionResult> Delete(Guid routeId, CancellationToken ct) =>
        Ok(new BaseResponse<DeleteVersionedRouteResult> { Success = true, Message = "Route deleted.",
            Data = await sender.Send(new DeleteVersionedRouteCommand(User.GetRequiredUserId(), routeId), ct) });

    /// <summary>
    /// ADR-0102: Technical Staff return the current submitted revision, still waiting for its test run, to Staff with a
    /// reason of at least 10 characters. 409 ROUTE_ALREADY_PASSED, ROUTE_TEST_RUN_OPEN, ROUTE_RETURNED or ROUTE_NOT_SUBMITTED.
    /// </summary>
    [HttpPost("technical/route-revisions/{revisionId:guid}/return")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<IActionResult> Return(Guid revisionId, [FromBody] ReturnRouteRevisionRequest request, CancellationToken ct) =>
        Ok(new BaseResponse<RouteRevisionView> { Success = true, Message = "Route revision returned to Staff.",
            Data = await sender.Send(new ReturnRouteRevisionCommand(User.GetRequiredUserId(), revisionId, request), ct) });

    [HttpGet("routes/{routeId:guid}/revisions")]
    [Authorize(Roles = ApplicationRoles.Staff + "," + ApplicationRoles.TechnicalStaff)]
    public async Task<IActionResult> History(Guid routeId, [FromQuery] Guid? revisionId, [FromQuery] bool includeHistory = true, CancellationToken ct = default) =>
        Ok(new BaseResponse<RouteRevisionView> { Success = true, Message = "Route revision retrieved.",
            Data = await sender.Send(new GetRouteRevisionQuery(routeId, revisionId, includeHistory), ct) });

    [HttpGet("technical/route-verifications/queue")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<IActionResult> Queue(CancellationToken ct) =>
        Ok(new BaseResponse<IReadOnlyList<RouteRevisionView>> { Success = true, Message = "Submitted route revisions retrieved.",
            Data = await sender.Send(new ListRouteRevisionQueueQuery(), ct) });

    [HttpGet("technical/route-verifications/rerun-queue")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<IActionResult> RerunQueue(CancellationToken ct) =>
        Ok(new BaseResponse<IReadOnlyList<RouteRevisionView>> { Success = true, Message = "Route revisions needing a new test run retrieved.",
            Data = await sender.Send(new ListRouteRerunQueueQuery(), ct) });

    [HttpGet("technical/route-verifications/participants")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<IActionResult> Participants(CancellationToken ct) =>
        Ok(new BaseResponse<IReadOnlyList<RouteTestParticipantView>> { Success = true, Message = "Route test participants retrieved.",
            Data = await sender.Send(new ListRouteTestParticipantsQuery(), ct) });

    /// <summary>
    /// ADR-0098: the manual PASS/FAIL record is retired; the robot drives the route instead
    /// (<c>POST /api/technical/route-revisions/{id}/test-runs</c>). Recorded runs stay readable. The body is not read.
    /// </summary>
    [HttpPost("technical/routes/{routeId:guid}/revisions/{revisionId:guid}/test-runs")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public ActionResult<BaseResponse<object?>> RecordRun(Guid routeId, Guid revisionId) =>
        StatusCode(StatusCodes.Status410Gone, BaseResponse.Fail(
            "Đã bỏ ghi kết quả chạy thử tuyến bằng tay. Hãy cho robot chạy thử tuyến; máy sẽ đo việc tới từng điểm.",
            ManualRouteTestRetiredCode));

    public const string ManualRouteTestRetiredCode = "ROUTE_TEST_MANUAL_RETIRED";
}
