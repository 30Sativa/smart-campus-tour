using MediatR;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Application.Features.StudentTour.Queries.GetNarrationAudio;

namespace SmartCampus.Api.Controllers;

/// <summary>
/// ADR-0081: the spoken file of an approved narration revision, read by the server voice (MP3 from Azure, WAV from
/// Gemini since ADR-0088). Anonymous: an approved narration is campus text every Viewer of a Tour hears, the id is
/// unguessable, and an audio element sends no Student header.
/// A revision's text never changes, so the file is cached for a year.
/// </summary>
[ApiController]
[Route("api/narration-audio")]
public sealed class NarrationAudioController(ISender sender) : ControllerBase
{
    [HttpGet("{narrationRevisionId:guid}")]
    public async Task<IActionResult> Get(Guid narrationRevisionId, CancellationToken ct)
    {
        var file = await sender.Send(new GetNarrationAudioQuery(narrationRevisionId), ct);
        Response.Headers.CacheControl = "public, max-age=31536000, immutable";
        return File(file.Audio, file.MediaType, enableRangeProcessing: true);
    }
}
