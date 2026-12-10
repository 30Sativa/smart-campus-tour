using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Speech;

namespace SmartCampus.Infrastructure.Integrations.Speech;

/// <summary>
/// ADR-0081/0088: which server voice reads narration. Settings are validated when this is built (at startup):
/// Gemini when <c>GeminiSpeech:Key</c> is set, else Azure (off without its settings). Both set fails, because two
/// voices would split the Viewers again.
/// </summary>
public sealed class NarrationSpeechChoice
{
    public AzureSpeechConfiguration Azure { get; }
    public GeminiSpeechConfiguration Gemini { get; }

    public NarrationSpeechChoice(IConfiguration configuration)
    {
        Azure = new AzureSpeechConfiguration(configuration);
        Gemini = new GeminiSpeechConfiguration(configuration);
        if (Azure.Enabled && Gemini.Enabled)
            throw new InvalidOperationException("Set either AzureSpeech or GeminiSpeech for narration audio, not both.");
    }

    public INarrationSpeech Create(HttpClient client, ILoggerFactory loggers) =>
        Gemini.Enabled
            ? new GeminiNarrationSpeech(client, Gemini, loggers.CreateLogger<GeminiNarrationSpeech>())
            : new AzureNarrationSpeech(client, Azure, loggers.CreateLogger<AzureNarrationSpeech>());
}
