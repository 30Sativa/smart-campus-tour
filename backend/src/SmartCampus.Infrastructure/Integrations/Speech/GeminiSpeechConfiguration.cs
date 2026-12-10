using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;

namespace SmartCampus.Infrastructure.Integrations.Speech;

/// <summary>
/// ADR-0088: opt-in Gemini text-to-speech for narration audio, the alternative to Azure (ADR-0081). Without
/// <c>GeminiSpeech:Key</c> it stays off. The key is a secret: user secrets or deployment secrets, never Git.
/// </summary>
public sealed partial class GeminiSpeechConfiguration
{
    public const string DefaultModel = "gemini-3.8-flash-tts";
    public const string DefaultVoice = "Charon";

    /// <summary>How the voice reads: a campus guide, clear Vietnamese, a little under normal speed (as Azure's −10 %).</summary>
    public const string DefaultStyle =
        "Hướng dẫn viên tham quan trường, giọng thân thiện, đọc tiếng Việt rõ ràng, tốc độ chậm vừa phải.";

    public const int MaxStyleLength = 300;

    public static readonly Uri Endpoint = new("https://generativelanguage.googleapis.com/v1beta/interactions");

    public bool Enabled { get; }
    public string Key { get; } = "";
    public string Model { get; } = DefaultModel;
    public string Voice { get; } = DefaultVoice;
    public string Style { get; } = DefaultStyle;

    public GeminiSpeechConfiguration(IConfiguration configuration)
    {
        var key = configuration["GeminiSpeech:Key"]?.Trim() ?? "";
        if (key.Length == 0) return;
        if (key.Length < 20)
            throw new InvalidOperationException("GeminiSpeech:Key must be at least 20 characters.");
        var model = configuration["GeminiSpeech:Model"]?.Trim();
        if (!string.IsNullOrEmpty(model))
        {
            if (!ModelPattern().IsMatch(model))
                throw new InvalidOperationException("GeminiSpeech:Model must be a TTS model name such as 'gemini-3.8-flash-tts'.");
            Model = model;
        }
        var voice = configuration["GeminiSpeech:Voice"]?.Trim();
        if (!string.IsNullOrEmpty(voice))
        {
            if (!VoicePattern().IsMatch(voice))
                throw new InvalidOperationException("GeminiSpeech:Voice must be a prebuilt voice name such as 'Charon'.");
            Voice = voice;
        }
        var style = configuration["GeminiSpeech:Style"]?.Trim();
        if (!string.IsNullOrEmpty(style))
        {
            if (style.Length > MaxStyleLength)
                throw new InvalidOperationException($"GeminiSpeech:Style must be at most {MaxStyleLength} characters.");
            Style = style;
        }
        Key = key;
        Enabled = true;
    }

    [GeneratedRegex("^gemini-[a-z0-9.-]*tts[a-z0-9.-]*$")]
    private static partial Regex ModelPattern();

    [GeneratedRegex("^[A-Z][a-z]{2,19}$")]
    private static partial Regex VoicePattern();
}
