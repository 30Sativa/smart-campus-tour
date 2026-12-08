using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StudentTour;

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
