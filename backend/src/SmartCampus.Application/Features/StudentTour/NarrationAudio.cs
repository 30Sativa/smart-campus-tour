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
