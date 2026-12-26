using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Api.Common.Requests;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Features.MapPoi.Commands.ImportPoiFiles;
using SmartCampus.Application.Features.MapPoi.PoiImport;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;
using SmartCampus.Application.Features.MapPoi.Queries.PreviewPoiImport;

namespace SmartCampus.Api.Controllers;

[ApiController]
[Route("api/technical/poi-imports")]
[Authorize(Roles = ApplicationRoles.TechnicalStaff)]
public sealed class PoiImportsController(ISender sender) : ControllerBase
{
    [HttpPost("preview")]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    [RequestSizeLimit(PoiImportFileSet.MaxUploadBytes + 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = PoiImportFileSet.MaxUploadBytes + 1024 * 1024)]
    public async Task<ActionResult<BaseResponse<PoiImportPreview>>> PreviewPoiImport(
        [FromForm] Guid mapVersionId, [FromForm] string robotCode, [FromForm] IFormFileCollection files, CancellationToken ct)
    {
        var uploads = await ReadUploadsAsync(files, ct);
        var result = await sender.Send(new PreviewPoiImportQuery(new(mapVersionId, robotCode, uploads)), ct);
        return Ok(BaseResponse.Ok(result, "POI import preview built; nothing was saved."));
    }

    [HttpPost]
    [Authorize(Roles = ApplicationRoles.TechnicalStaff)]
    [RequestSizeLimit(PoiImportFileSet.MaxUploadBytes + 1024 * 1024)]
    [RequestFormLimits(MultipartBodyLengthLimit = PoiImportFileSet.MaxUploadBytes + 1024 * 1024)]
    public async Task<ActionResult<BaseResponse<PoiImportResult>>> ImportPois(
        [FromForm] Guid requestId, [FromForm] Guid mapVersionId, [FromForm] string robotCode, [FromForm] string evidenceNote,
        [FromForm] IFormFileCollection files, CancellationToken ct)
    {
        var uploads = await ReadUploadsAsync(files, ct);
        var result = await sender.Send(new ImportPoiFilesCommand(User.GetRequiredUserId(),
            new(requestId, mapVersionId, robotCode, evidenceNote, uploads)), ct);
        return Ok(BaseResponse.Ok(result, "POI files imported."));
    }

    private static async Task<IReadOnlyList<PoiImportUpload>> ReadUploadsAsync(IFormFileCollection files, CancellationToken ct) =>
        (await FormFileReader.ReadAllAsync(files, ct))
            .Select(file => new PoiImportUpload(file.FileName, file.Bytes))
            .ToArray();
}
