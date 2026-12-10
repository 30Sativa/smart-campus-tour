using System.Text.RegularExpressions;
using Microsoft.Extensions.Configuration;

namespace SmartCampus.Infrastructure.Integrations.Speech;

/// <summary>
/// ADR-0081: opt-in Azure AI Speech for narration audio. Without <c>AzureSpeech:Region</c> and <c>AzureSpeech:Key</c>
/// the Student page keeps the browser voice. The key is a secret: user secrets or deployment secrets, never Git.
/// </summary>
public sealed partial class AzureSpeechConfiguration
{
    public const string DefaultVoice = "vi-VN-HoaiMyNeural";

    public bool Enabled { get; }
    public Uri? Endpoint { get; }
    public string Key { get; } = "";
    public string Voice { get; } = DefaultVoice;

    /// <summary>The voice's own locale (vi-VN for HoaiMy), for the SSML <c>xml:lang</c>.</summary>
    public string Locale => Voice[..Voice.IndexOf('-', 3)];

    public AzureSpeechConfiguration(IConfiguration configuration)
    {
        var region = configuration["AzureSpeech:Region"]?.Trim().ToLowerInvariant() ?? "";
        var key = configuration["AzureSpeech:Key"]?.Trim() ?? "";
        if (region.Length == 0 && key.Length == 0) return;
        if (region.Length == 0 || key.Length == 0)
            throw new InvalidOperationException("AzureSpeech:Region and AzureSpeech:Key must be set together.");
        if (!RegionPattern().IsMatch(region))
            throw new InvalidOperationException("AzureSpeech:Region must be an Azure region name such as 'southeastasia'.");
        if (key.Length < 16)
            throw new InvalidOperationException("AzureSpeech:Key must be at least 16 characters.");
        var voice = configuration["AzureSpeech:Voice"]?.Trim();
        if (!string.IsNullOrEmpty(voice))
        {
            if (!VoicePattern().IsMatch(voice))
                throw new InvalidOperationException("AzureSpeech:Voice must be a neural voice name such as 'vi-VN-HoaiMyNeural'.");
            Voice = voice;
        }
        Endpoint = new Uri($"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1");
        Key = key;
        Enabled = true;
    }

    [GeneratedRegex("^[a-z][a-z0-9]{1,39}$")]
    private static partial Regex RegionPattern();

    [GeneratedRegex("^[a-z]{2,3}-[A-Z]{2}-[A-Za-z0-9]+Neural$")]
    private static partial Regex VoicePattern();
}
