using System.Collections.Concurrent;
using System.Diagnostics;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Infrastructure.Integrations.Speech;

/// <summary>
/// ADR-0081: reads narration with one Azure neural voice (HoaiMy by default) through the Speech REST API and keeps
/// each file in memory, so a text goes to Azure once per process however many Viewers play it. Concurrent requests
/// for the same text share one call. Logs status, length and timing, never the text.
/// </summary>
public sealed class AzureNarrationSpeech(HttpClient client, AzureSpeechConfiguration configuration,
    ILogger<AzureNarrationSpeech> logger) : INarrationSpeech
{
    public const int MaxCachedFiles = 256;
    public const int MaxAudioBytes = 16 * 1024 * 1024;
    public const string OutputFormat = "audio-24khz-48kbitrate-mono-mp3";

    /// <summary>A little under normal speed, so Viewers follow a guide's pace over the live video.</summary>
    public const string Rate = "-10%";

    private static readonly TimeSpan Budget = TimeSpan.FromSeconds(30);

    private readonly ConcurrentDictionary<string, Lazy<Task<byte[]>>> files = new();

    public bool Enabled => configuration.Enabled;

    private static ServiceUnavailableException Unavailable() =>
        new("Âm thanh thuyết minh đang tạm thời không tạo được.", "NARRATION_AUDIO_UNAVAILABLE");

    public async Task<byte[]> SynthesizeAsync(string text, CancellationToken ct)
    {
        if (!Enabled) throw Unavailable();
        var key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(configuration.Voice + "\n" + text)));
        // A crude bound: a campus's narration fits many times over, so emptying it is rare and only costs refetches.
        if (files.Count >= MaxCachedFiles && !files.ContainsKey(key)) files.Clear();
        // The call is not tied to the first caller's request: one Viewer leaving must not fail the others waiting.
        var file = files.GetOrAdd(key, _ => new Lazy<Task<byte[]>>(() => FetchAsync(text)));
        try
        {
            return await file.Value.WaitAsync(ct);
        }
        catch when (file.Value.IsFaulted || file.Value.IsCanceled)
        {
            // A failure is not kept: the next request asks Azure again.
            files.TryRemove(new KeyValuePair<string, Lazy<Task<byte[]>>>(key, file));
            throw;
        }
    }

    public static string Ssml(string voice, string locale, string text) =>
        $"<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xml:lang=\"{locale}\">" +
        $"<voice name=\"{voice}\"><prosody rate=\"{Rate}\">{SecurityElement.Escape(text)}</prosody></voice></speak>";

    private async Task<byte[]> FetchAsync(string text)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, configuration.Endpoint);
        request.Headers.Add("Ocp-Apim-Subscription-Key", configuration.Key);
        request.Headers.Add("X-Microsoft-OutputFormat", OutputFormat);
        request.Headers.UserAgent.ParseAdd("SmartCampus.Api");
        request.Content = new StringContent(Ssml(configuration.Voice, configuration.Locale, text), Encoding.UTF8,
            "application/ssml+xml");

        using var budget = new CancellationTokenSource(Budget);
        var started = Stopwatch.GetTimestamp();
        int? status = null;
        try
        {
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, budget.Token);
            status = (int)response.StatusCode;
            if (!response.IsSuccessStatusCode || response.Content.Headers.ContentLength > MaxAudioBytes) throw Unavailable();
            var audio = await response.Content.ReadAsByteArrayAsync(budget.Token);
            if (audio.Length == 0 || audio.Length > MaxAudioBytes) throw Unavailable();
            logger.LogInformation("Narration audio synthesized: {Chars} chars, {Bytes} bytes in {Ms} ms",
                text.Length, audio.Length, (int)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
            return audio;
        }
        catch (Exception error) when (error is HttpRequestException or OperationCanceledException or ServiceUnavailableException)
        {
            logger.LogWarning("Narration audio failed: status {Status}, {Error} after {Ms} ms", status,
                error.GetType().Name, (int)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
            throw error as ServiceUnavailableException ?? Unavailable();
        }
    }
}
