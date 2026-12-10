using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using SmartCampus.Infrastructure.Integrations.Speech;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0081/0088: which server voice the API starts with.</summary>
public sealed class NarrationSpeechChoiceTests
{
    private static NarrationSpeechChoice Choice(bool azure, bool gemini) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AzureSpeech:Region"] = azure ? "southeastasia" : null,
            ["AzureSpeech:Key"] = azure ? "azure-speech-test-key-01" : null,
            ["GeminiSpeech:Key"] = gemini ? "gemini-speech-test-key-000001" : null,
        }).Build());

    private static Application.Common.Abstractions.Speech.INarrationSpeech Create(NarrationSpeechChoice choice) =>
        choice.Create(new HttpClient(), NullLoggerFactory.Instance);

    [Fact]
    public void Nothing_Set_StartsWithTheVoiceOff_SoBrowsersSpeak()
    {
        var speech = Create(Choice(azure: false, gemini: false));
        Assert.False(speech.Enabled);
    }

    [Fact]
    public void Azure_Set_ReadsMp3WithAzure()
    {
        var speech = Create(Choice(azure: true, gemini: false));
        Assert.IsType<AzureNarrationSpeech>(speech);
        Assert.True(speech.Enabled);
        Assert.Equal("audio/mpeg", speech.MediaType);
    }

    [Fact]
    public void Gemini_Set_ReadsWavWithGemini()
    {
        var speech = Create(Choice(azure: false, gemini: true));
        Assert.IsType<GeminiNarrationSpeech>(speech);
        Assert.True(speech.Enabled);
        Assert.Equal("audio/wav", speech.MediaType);
    }

    [Fact]
    public void Both_Set_FailsAtStartup()
    {
        var error = Assert.Throws<InvalidOperationException>(() => Choice(azure: true, gemini: true));
        Assert.Contains("not both", error.Message);
    }

    [Fact]
    public void InvalidGeminiKey_FailsAtStartup() =>
        Assert.Throws<InvalidOperationException>(() => new NarrationSpeechChoice(
            new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GeminiSpeech:Key"] = "short",
            }).Build()));
}
