using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>ADR-0081: where the Student page fetches the spoken narration of one narration revision.</summary>
public static class NarrationAudio
{
    public static string PathFor(Guid narrationRevisionId) => $"/api/narration-audio/{narrationRevisionId:D}";
}

/// <summary>
/// ADR-0081: the spoken file of an approved (or since superseded) narration revision. Its text never changes once
/// approved, so the file is the same for every request. A draft is never spoken: it reads as not found.
/// </summary>
public sealed record GetNarrationAudioQuery(Guid NarrationRevisionId) : IQuery<NarrationAudioFile>;

/// <summary>The audio bytes and their media type (audio/mpeg from Azure, audio/wav from Gemini).</summary>
public sealed record NarrationAudioFile(byte[] Audio, string MediaType);

public sealed class GetNarrationAudioQueryHandler(IStudentTourViewReader reader, INarrationSpeech speech)
    : IRequestHandler<GetNarrationAudioQuery, NarrationAudioFile>
{
    public async Task<NarrationAudioFile> Handle(GetNarrationAudioQuery query, CancellationToken ct)
    {
        var text = speech.Enabled ? await reader.FindApprovedNarrationTextAsync(query.NarrationRevisionId, ct) : null;
        if (string.IsNullOrWhiteSpace(text))
            throw new NotFoundException("Không có âm thanh thuyết minh này.", "NARRATION_AUDIO_NOT_FOUND");
        return new NarrationAudioFile(await speech.SynthesizeAsync(text, ct), speech.MediaType);
    }
}
