using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Api.Controllers.Contracts;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Mapping.Commands.CancelMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.StartMappingSession;
using SmartCampus.Application.Features.Mapping.Commands.StopMappingSession;
using SmartCampus.Application.Features.Mapping.Queries.GetMappingPreview;
using SmartCampus.Application.Features.Mapping.Queries.GetMappingSession;
using SmartCampus.Application.Features.Mapping.Queries.ListMappingSessions;

namespace SmartCampus.Api.Controllers;

/// <summary>ADR-0092: Technical Staff scan a map with a robot that holds no map.</summary>
[ApiController]
[Route("api/technical/mapping-sessions")]
[Authorize(Roles = ApplicationRoles.TechnicalStaff)]
public sealed class TechnicalMappingSessionsController(ISender sender) : ControllerBase
{
    [HttpPost]
    [RequestSizeLimit(4 * 1024)]
    public async Task<ActionResult<BaseResponse<MappingSessionView>>> Start([FromBody] StartMappingSessionRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new StartMappingSessionCommand(User.GetRequiredUserId(), request.RequestId, request.RobotId,
            request.AreaKey, request.NewArea is { } area ? new NewMappingArea(area.AreaKey, area.DisplayName) : null), ct),
            "Mapping session started."));

    [HttpPost("{id:guid}/stop")]
    public async Task<ActionResult<BaseResponse<MappingSessionView>>> Stop(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new StopMappingSessionCommand(User.GetRequiredUserId(), id), ct), "Saving the scanned map."));

    [HttpPost("{id:guid}/cancel")]
    [RequestSizeLimit(4 * 1024)]
    public async Task<ActionResult<BaseResponse<MappingSessionView>>> Cancel(Guid id, [FromBody] CancelMappingSessionRequest? request,
        CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new CancelMappingSessionCommand(User.GetRequiredUserId(), id, request?.Reason), ct),
            "Mapping session cancelled."));

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<BaseResponse<MappingSessionView>>> Get(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetMappingSessionQuery(id), ct), "Mapping session retrieved."));

    [HttpGet]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<MappingSessionView>>>> List([FromQuery] bool active = false,
        CancellationToken ct = default) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListMappingSessionsQuery(active), ct), "Mapping sessions retrieved."));

    [HttpGet("{id:guid}/preview")]
    public async Task<IActionResult> Preview(Guid id, CancellationToken ct)
    {
        var frame = await sender.Send(new GetMappingPreviewQuery(id), ct);
        Response.Headers.CacheControl = "no-store";
        return File(frame.Png, "image/png");
    }
}
