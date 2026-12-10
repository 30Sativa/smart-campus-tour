namespace SmartCampus.Application.Common.Abstractions.Speech;

/// <summary>
/// ADR-0081: the one server-side voice that reads approved POI narration, so every Viewer hears the same voice
/// whatever their browser. <see cref="Enabled"/> is false while no provider is configured; the Student page then
/// reads the text with the browser's own voice.
/// </summary>
public interface INarrationSpeech
{
    bool Enabled { get; }

    /// <summary>The media type of every file this voice returns: MP3 for Azure, WAV for Gemini (ADR-0088).</summary>
    string MediaType => "audio/mpeg";

    /// <summary>
    /// Audio of <paramref name="text"/> in <see cref="MediaType"/>. The same text gives the same file, so an
    /// implementation may cache it. Throws <c>ServiceUnavailableException</c> when the provider cannot speak it now.
    /// </summary>
    Task<byte[]> SynthesizeAsync(string text, CancellationToken ct);
}
