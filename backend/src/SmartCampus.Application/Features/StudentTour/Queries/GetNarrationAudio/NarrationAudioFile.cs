using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>The audio bytes and their media type (audio/mpeg from Azure, audio/wav from Gemini).</summary>
public sealed record NarrationAudioFile(byte[] Audio, string MediaType);
