using FluentValidation;
using FluentValidation.Results;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.RateLimiting;
using SmartCampus.Api.Common.Requests;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Mapping.Commands;

namespace SmartCampus.Api.Controllers;

/// <summary>ADR-0092 preview frame; <c>grid</c> and <c>robotPose</c> are optional (older bridges send only the PNG).</summary>
public sealed record FleetMappingPreviewRequest(Guid MappingSessionId, DateTimeOffset CapturedAt, string Png,
    FleetMappingPreviewGrid? Grid = null, FleetMappingRobotPose? RobotPose = null);

public sealed record FleetMappingPreviewGrid(int Width, int Height, double Resolution, double OriginX, double OriginY, int CellsPerPixel,
    int KnownCells);

public sealed record FleetMappingRobotPose(double X, double Y, double Yaw);

/// <summary>ADR-0092: what a scanning robot sends: the live preview and the saved package. Robot scheme only.</summary>
[ApiController]
[Route("api/fleet")]
[Authorize(AuthenticationSchemes = FleetRobotAuthentication.Scheme)]
public sealed class FleetMappingController(ISender sender) : ControllerBase
{
    // A 200 KB PNG is about 270 KB in base64, plus the envelope.
    [HttpPost("mapping/v1/preview")]
    [RequestSizeLimit(300 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetSync)]
    public async Task<ActionResult<BaseResponse<MappingPreviewAck>>> Preview([FromBody] FleetMappingPreviewRequest request, CancellationToken ct)
    {
        byte[] png;
        try { png = Convert.FromBase64String(request.Png ?? string.Empty); }
        catch (FormatException)
        {
            throw new ValidationException([new ValidationFailure("png", "png must be base64.") { ErrorCode = MappingErrorCodes.PreviewInvalid }]);
        }
        var grid = request.Grid is { } g
            ? new MappingPreviewGrid(g.Width, g.Height, g.Resolution, g.OriginX, g.OriginY, g.CellsPerPixel, g.KnownCells)
            : null;
        var pose = request.RobotPose is { } p ? new MappingRobotPose(p.X, p.Y, p.Yaw) : null;
        var ack = await sender.Send(new ReceiveMappingPreviewCommand(HttpContext.GetRequiredRobotCode(), request.MappingSessionId,
            request.CapturedAt, png, grid, pose), ct);
        return Ok(BaseResponse.Ok(ack, ack.Accepted ? "Preview accepted." : "Preview dropped (too soon)."));
    }

    [HttpPost("maps/v1/packages")]
    [RequestSizeLimit(MapPackageValidator.MaxPackageBytes + 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = MapPackageValidator.MaxPackageBytes + 1024 * 1024)]
    [EnableRateLimiting(ApiRateLimitPolicies.FleetSync)]
    public async Task<ActionResult<BaseResponse<ScannedMapVersion>>> UploadPackage([FromForm] Guid mappingSessionId,
        [FromForm] IFormFile package, CancellationToken ct)
    {
        var bytes = await FormFileReader.ReadBoundedBytesAsync(package, MapPackageValidator.MaxPackageBytes,
            $"Package must be between 1 and {MapPackageValidator.MaxPackageBytes} bytes.",
            "Gói bản đồ tải lên vượt kích thước khai báo hoặc kích thước cho phép.", ct);
        // The pipeline committed the session (FAILED for a refused package) before the refusal is answered here.
        var result = await sender.Send(new UploadScannedMapPackageCommand(HttpContext.GetRequiredRobotCode(), mappingSessionId, bytes), ct);
        if (result.Version is { } version) return Ok(BaseResponse.Ok(version, "Scanned map stored as a new version."));
        if (result.ErrorCode == MappingErrorCodes.PackageInvalid)
            throw new ValidationException([new ValidationFailure("package", result.ErrorMessage) { ErrorCode = MappingErrorCodes.PackageInvalid }]);
        throw new ConflictException(result.ErrorMessage ?? "Gói bản đồ bị từ chối.", result.ErrorCode ?? "CONFLICT");
    }
}
