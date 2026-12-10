using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.MapPoi;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api/technical")]
[Authorize(Roles = ApplicationRoles.TechnicalStaff)]
public sealed class PoiCheckController(ISender sender) : ControllerBase
{
    [HttpGet("poi-revisions/{id:guid}/check-runs")]
    public async Task<ActionResult<BaseResponse<PoiRevisionCheckRunsView>>> ListRevisionCheckRuns(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListPoiRevisionCheckRunsQuery(id), ct), "POI check runs retrieved."));

    [HttpPost("poi-revisions/{id:guid}/check-runs")]
    public async Task<ActionResult<BaseResponse<PoiCheckRunView>>> StartCheckRun(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new StartPoiCheckRunCommand(id, User.GetRequiredUserId()), ct), "POI check run started."));

    [HttpGet("poi-check-runs/{id:guid}")]
    public async Task<ActionResult<BaseResponse<PoiCheckRunView>>> GetCheckRun(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetPoiCheckRunQuery(id), ct), "POI check run retrieved."));

    [HttpPost("poi-check-runs/{id:guid}/camera")]
    public async Task<ActionResult<BaseResponse<PoiCheckRunView>>> ConfirmCamera(
        Guid id, [FromBody] ConfirmPoiCheckCameraRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ConfirmPoiCheckCameraCommand(id, User.GetRequiredUserId(), request.Confirmed, request.Note), ct),
            request.Confirmed ? "POI check camera confirmed." : "POI check camera rejected."));

    [HttpPost("poi-check-runs/{id:guid}/cancel")]
    public async Task<ActionResult<BaseResponse<PoiCheckRunView>>> CancelCheckRun(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new CancelPoiCheckRunCommand(id, User.GetRequiredUserId()), ct), "POI check run cancelled."));
}
