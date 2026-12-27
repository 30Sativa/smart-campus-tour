namespace SmartCampus.Application.Features.StudentTour.Queries.GetNarrationAudio;

/// <summary>The audio bytes and their media type (audio/mpeg from Azure, audio/wav from Gemini).</summary>
public sealed record NarrationAudioFile(byte[] Audio, string MediaType);
