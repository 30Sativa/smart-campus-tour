using MediatR;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Requests;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.DeleteMapArea;
using SmartCampus.Application.Features.MapPoi.Commands.RecordMapDeployment;
using SmartCampus.Application.Features.MapPoi.Commands.RemoveMapVersionModel;
using SmartCampus.Application.Features.MapPoi.Commands.ReopenMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.RestoreMapArea;
using SmartCampus.Application.Features.MapPoi.Commands.RetireMapArea;
using SmartCampus.Application.Features.MapPoi.Commands.RetireMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.SaveMapVersionModel;
using SmartCampus.Application.Features.MapPoi.Commands.UploadEditedMapPackage;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapModelUpload;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapRetirementImpact;
using SmartCampus.Application.Features.MapPoi.Queries.GetMapVersion;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapDeploymentChecks;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapVersions;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api")]
public sealed class MapVersionsController(ISender sender) : ControllerBase
{
    [HttpPost("technical/map-versions")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    [RequestSizeLimit(MapPackageValidator.MaxPackageBytes + 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = MapPackageValidator.MaxPackageBytes + 1024 * 1024)]
    public async Task<ActionResult<BaseResponse<MapVersionView>>> UploadMap(
        [FromForm] string areaKey, [FromForm] string areaName, [FromForm] Guid requestId,
        [FromForm] IFormFile package, [FromForm] bool confirmDimensionMismatch = false,
        [FromForm] bool createFirstVersion = false, CancellationToken ct = default)
    {
        var packageBytes = await FormFileReader.ReadBoundedBytesAsync(
            package,
            MapPackageValidator.MaxPackageBytes,
            $"Package must be between 1 and {MapPackageValidator.MaxPackageBytes} bytes.",
            "Gói bản đồ tải lên vượt kích thước khai báo hoặc kích thước cho phép.",
            ct);

        var result = await sender.Send(new CreateMapVersionCommand(User.GetRequiredUserId(),
            new(areaKey, areaName, requestId, packageBytes, confirmDimensionMismatch, createFirstVersion)), ct);
        return Ok(BaseResponse.Ok(result, "Map package validated and versioned."));
    }

    /// <summary>ADR-0092 decision 4: an edited copy of a ROBOT_SCAN/EDITED version becomes the next version of its area.</summary>
    [HttpPost("technical/map-versions/{id:guid}/edited-package")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    [RequestSizeLimit(MapPackageValidator.MaxPackageBytes + 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = MapPackageValidator.MaxPackageBytes + 1024 * 1024)]
    public async Task<ActionResult<BaseResponse<MapVersionView>>> UploadEditedMap(
        Guid id, [FromForm] Guid requestId, [FromForm] IFormFile package, CancellationToken ct)
    {
        var packageBytes = await FormFileReader.ReadBoundedBytesAsync(
            package,
            MapPackageValidator.MaxPackageBytes,
            $"Package must be between 1 and {MapPackageValidator.MaxPackageBytes} bytes.",
            "Gói bản đồ tải lên vượt kích thước khai báo hoặc kích thước cho phép.",
            ct);
        var result = await sender.Send(new UploadEditedMapPackageCommand(User.GetRequiredUserId(), id, requestId, packageBytes), ct);
        return Ok(BaseResponse.Ok(result, "Edited map package validated and versioned."));
    }

    [HttpGet("technical/map-areas")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<MapAreaOption>>>> ListMapAreas(CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListMapAreasQuery(), ct), "Map areas retrieved."));

    /// <summary>"Ngừng sử dụng khu vực": retires every version of the area still in use, or 409 AREA_IN_USE.</summary>
    [HttpPut("technical/map-areas/{id}/retire")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapAreaRetirementResult>>> RetireMapArea(
        string id, [FromBody] RetireMapAreaRequest? request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RetireMapAreaCommand(User.GetRequiredUserId(), id, request ?? new(null)), ct),
            "Map area retired; its history is kept."));

    /// <summary>"Khôi phục" an area: reopens its newest retired version.</summary>
    [HttpPut("technical/map-areas/{id}/restore")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapAreaRestoreResult>>> RestoreMapArea(string id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RestoreMapAreaCommand(User.GetRequiredUserId(), id), ct), "Map area restored."));

    /// <summary>"Xóa khu vực": only an area nothing refers to, else 409 AREA_HAS_DATA.</summary>
    [HttpDelete("technical/map-areas/{id}")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapAreaDeleteResult>>> DeleteMapArea(string id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new DeleteMapAreaCommand(User.GetRequiredUserId(), id), ct), "Map area deleted."));

    [HttpGet("maps/versions")]
    [Authorize(Roles = ApiRolePolicies.StaffAndTechnical)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<MapVersionListItem>>>> ListMaps(
        [FromQuery] string? areaKey, [FromQuery] int take = 50, [FromQuery] bool includeRetired = false, CancellationToken ct = default) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListMapVersionsQuery(areaKey, take, includeRetired), ct), "Map versions retrieved."));

    [HttpGet("maps/versions/{id:guid}")]
    [Authorize(Roles = ApiRolePolicies.StaffAndTechnical)]
    public async Task<ActionResult<BaseResponse<MapVersionListItem>>> GetMap(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetMapVersionQuery(id), ct), "Map version retrieved."));

    [HttpGet("maps/versions/{id:guid}/package")]
    [Authorize(AuthenticationSchemes = $"{JwtBearerDefaults.AuthenticationScheme},{FleetRobotAuthentication.Scheme}")]
    public async Task<IActionResult> DownloadMap(Guid id, CancellationToken ct)
    {
        string? requestingRobotCode = null;
        if (HttpContext.Items.ContainsKey(FleetRobotAuthentication.RequestProofItemKey))
        {
            requestingRobotCode = HttpContext.GetRequiredRobotCode();
        }
        else if (!User.IsInRole(ApplicationRoles.Staff) && !User.IsInRole(ApplicationRoles.TechnicalStaff))
        {
            return Forbid();
        }

        var package = await sender.Send(new GetMapPackageQuery(id, requestingRobotCode), ct);
        Response.Headers.ETag = $"\"{package.Sha256}\"";
        return File(package.Bytes, "application/zip", package.FileName, enableRangeProcessing: false);
    }

    [HttpPost("technical/map-versions/{id:guid}/deployment-checks")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapDeploymentCheckView>>> RecordDeployment(
        Guid id, [FromBody] RecordMapDeploymentRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RecordMapDeploymentCommand(User.GetRequiredUserId(), id, request), ct), "Deployment check recorded."));

    [HttpGet("technical/map-versions/{id:guid}/retirement-impact")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapRetirementImpact>>> GetMapRetirementImpact(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetMapRetirementImpactQuery(id), ct), "Map retirement impact retrieved."));

    [HttpPost("technical/map-versions/{id:guid}/retire")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapVersionView>>> RetireMapVersion(
        Guid id, [FromBody] RetireMapVersionRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RetireMapVersionCommand(User.GetRequiredUserId(), id, request), ct), "Map version retired; its history is kept."));

    [HttpPost("technical/map-versions/{id:guid}/reopen")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapVersionView>>> ReopenMapVersion(
        Guid id, [FromBody] ReopenMapVersionRequest? request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ReopenMapVersionCommand(User.GetRequiredUserId(), id, request ?? new(null)), ct), "Map version reopened."));

    [HttpGet("technical/map-versions/{id:guid}/deployment-checks")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<IReadOnlyList<MapDeploymentCheckView>>>> ListDeploymentChecks(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new ListMapDeploymentChecksQuery(id), ct), "Deployment history retrieved."));

    [HttpPost("technical/map-versions/{id:guid}/model-upload")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapModelUploadTicket>>> GetMapModelUpload(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new GetMapModelUploadQuery(id), ct), "3D model upload signed."));

    [HttpPost("technical/map-versions/{id:guid}/model")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapVersionModelView>>> SaveMapVersionModel(
        Guid id, [FromBody] SaveMapVersionModelRequest request, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new SaveMapVersionModelCommand(User.GetRequiredUserId(), id, request), ct), "3D model saved."));

    [HttpDelete("technical/map-versions/{id:guid}/model")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    public async Task<ActionResult<BaseResponse<MapVersionModelRemoval>>> RemoveMapVersionModel(Guid id, CancellationToken ct) =>
        Ok(BaseResponse.Ok(await sender.Send(new RemoveMapVersionModelCommand(User.GetRequiredUserId(), id), ct), "3D model removed."));
}
