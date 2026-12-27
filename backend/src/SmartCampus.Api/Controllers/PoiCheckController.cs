using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.MapPoi.Commands.CancelPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.Commands.ConfirmPoiCheckCamera;
using SmartCampus.Application.Features.MapPoi.Commands.StartPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiCheckRun;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiRevisionCheckRuns;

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

    /// <summary>
    /// ADR-0095, update 2026-12-10: the starter's on-site answer, JSON <c>{ confirmed, note, photoUrl }</c>. The photo is not
    /// sent here as a file: like a deployment check (ADR-0078) the browser uploads it with a signed evidence-photo upload
    /// and sends its delivery URL. 403 <c>STARTER_ONLY</c>, 400 <c>PHOTO_REQUIRED</c>, 409 <c>RUN_NOT_ARRIVED</c>.
    /// </summary>
    [HttpPost("poi-check-runs/{id:guid}/camera")]
    public async Task<ActionResult<BaseResponse<PoiCheckRunView>>> ConfirmCamera(
        Guid id, [FromBody] ConfirmPoiCheckCameraRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(
                new ConfirmPoiCheckCameraCommand(id, User.GetRequiredUserId(), request.Confirmed, request.Note, request.PhotoUrl), ct),
            request.Confirmed ? "POI check confirmed on site." : "POI check rejected on site."));

    [HttpPost("poi-check-runs/{id:guid}/cancel")]
    public async Task<ActionResult<BaseResponse<PoiCheckRunView>>> CancelCheckRun(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new CancelPoiCheckRunCommand(id, User.GetRequiredUserId()), ct), "POI check run cancelled."));
}
