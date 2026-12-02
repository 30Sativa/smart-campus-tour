using MediatR;
using Microsoft.AspNetCore.Mvc;
using SmartCampus.Application.Features.StudentTour;

namespace SmartCampus.Api.Controllers;

/// <summary>
/// ADR-0081: the MP3 of an approved narration revision, read by the server voice. Anonymous: an approved narration is
/// campus text every Viewer of a Tour hears, the id is unguessable, and an audio element sends no Student header.
/// A revision's text never changes, so the file is cached for a year.
/// </summary>
[ApiController]
[Route("api/narration-audio")]
public sealed class NarrationAudioController(ISender sender) : ControllerBase
{
    [HttpGet("{narrationRevisionId:guid}")]
    public async Task<IActionResult> Get(Guid narrationRevisionId, CancellationToken ct)
    {
        var audio = await sender.Send(new GetNarrationAudioQuery(narrationRevisionId), ct);
        Response.Headers.CacheControl = "public, max-age=31536000, immutable";
        return File(audio, "audio/mpeg", enableRangeProcessing: true);
    }
}
