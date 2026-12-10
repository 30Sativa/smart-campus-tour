using System.Buffers.Binary;
using System.Diagnostics;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Infrastructure.Integrations.Speech;

/// <summary>
/// ADR-0088: reads narration with one Gemini prebuilt voice (Charon by default) through the Interactions API and keeps
/// each file in memory (<see cref="SpokenFileCache"/>). Gemini returns WAV (24 kHz mono 16-bit), about 2.9 MB a
/// minute, so fewer files are kept than for Azure's MP3. Logs status, length and timing, never the text or the key.
/// </summary>
public sealed class GeminiNarrationSpeech(HttpClient client, GeminiSpeechConfiguration configuration,
    ILogger<GeminiNarrationSpeech> logger) : INarrationSpeech
{
    public const int MaxCachedFiles = 64;
    public const int MaxAudioBytes = 16 * 1024 * 1024;
    public const int SampleRate = 24000;

    /// <summary>Gemini speech takes longer than Azure, more so for a long stop.</summary>
    private static readonly TimeSpan Budget = TimeSpan.FromSeconds(60);

    private readonly SpokenFileCache files = new(MaxCachedFiles);

    public bool Enabled => configuration.Enabled;

    public string MediaType => "audio/wav";

    private static ServiceUnavailableException Unavailable() =>
        new("Âm thanh thuyết minh đang tạm thời không tạo được.", "NARRATION_AUDIO_UNAVAILABLE");

    public async Task<byte[]> SynthesizeAsync(string text, CancellationToken ct)
    {
        if (!Enabled) throw Unavailable();
        return await files.GetAsync($"{configuration.Model}\n{configuration.Voice}\n{configuration.Style}", text,
            () => FetchAsync(text), ct);
    }

    public static JsonObject RequestBody(string model, string voice, string style, string text) => new()
    {
        ["model"] = model,
        ["input"] = new JsonArray(new JsonObject
        {
            ["type"] = "user_input",
            ["content"] = new JsonArray(new JsonObject
            {
                ["type"] = "text",
                ["text"] = text,
                ["annotations"] = new JsonArray(new JsonObject { ["type"] = "speech_metadata", ["style"] = style }),
            }),
        }),
        ["response_format"] = new JsonObject { ["type"] = "audio" },
        ["generation_config"] = new JsonObject
        {
            ["speech_config"] = new JsonArray(new JsonObject { ["voice"] = voice }),
        },
    };

    /// <summary>The last audio part the model produced, base64-decoded; null when the answer has none.</summary>
    public static byte[]? AudioOf(JsonNode? answer)
    {
        string? data = null;
        foreach (var step in (answer as JsonObject)?["steps"] as JsonArray ?? [])
        {
            if (step is not JsonObject stepObject || Text(stepObject["type"]) is { } type && type != "model_output") continue;
            foreach (var part in stepObject["content"] as JsonArray ?? [])
                if (part is JsonObject partObject && Text(partObject["type"]) == "audio"
                    && Text(partObject["data"]) is { Length: > 0 } d)
                    data = d;
        }
        if (data is null) return null;
        try { return Convert.FromBase64String(data); }
        catch (FormatException) { return null; }
    }

    /// <summary>A JSON string's value; null for anything else, so an unexpected shape reads as "no audio".</summary>
    private static string? Text(JsonNode? node) =>
        node is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;

    /// <summary>The file as WAV: Gemini's WAV as is, raw 16-bit PCM wrapped in a WAV header.</summary>
    public static byte[] AsWav(byte[] audio)
    {
        if (audio.Length >= 12 && audio.AsSpan(0, 4).SequenceEqual("RIFF"u8) && audio.AsSpan(8, 4).SequenceEqual("WAVE"u8))
            return audio;
        var wav = new byte[44 + audio.Length];
        var span = wav.AsSpan();
        "RIFF"u8.CopyTo(span);
        BinaryPrimitives.WriteInt32LittleEndian(span[4..], 36 + audio.Length);
        "WAVEfmt "u8.CopyTo(span[8..]);
        BinaryPrimitives.WriteInt32LittleEndian(span[16..], 16);
        BinaryPrimitives.WriteInt16LittleEndian(span[20..], 1); // PCM
        BinaryPrimitives.WriteInt16LittleEndian(span[22..], 1); // mono
        BinaryPrimitives.WriteInt32LittleEndian(span[24..], SampleRate);
        BinaryPrimitives.WriteInt32LittleEndian(span[28..], SampleRate * 2);
        BinaryPrimitives.WriteInt16LittleEndian(span[32..], 2);
        BinaryPrimitives.WriteInt16LittleEndian(span[34..], 16);
        "data"u8.CopyTo(span[36..]);
        BinaryPrimitives.WriteInt32LittleEndian(span[40..], audio.Length);
        audio.CopyTo(span[44..]);
        return wav;
    }

    private async Task<byte[]> FetchAsync(string text)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, GeminiSpeechConfiguration.Endpoint);
        request.Headers.Add("x-goog-api-key", configuration.Key);
        request.Headers.UserAgent.ParseAdd("SmartCampus.Api");
        request.Content = JsonContent.Create(
            RequestBody(configuration.Model, configuration.Voice, configuration.Style, text));

        using var budget = new CancellationTokenSource(Budget);
        var started = Stopwatch.GetTimestamp();
        int? status = null;
        try
        {
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, budget.Token);
            status = (int)response.StatusCode;
            // Base64 inside JSON is a third larger than the audio.
            if (!response.IsSuccessStatusCode || response.Content.Headers.ContentLength > MaxAudioBytes / 3 * 4 + 65536)
                throw Unavailable();
            await using var body = await response.Content.ReadAsStreamAsync(budget.Token);
            var audio = AudioOf(await JsonNode.ParseAsync(body, cancellationToken: budget.Token));
            if (audio is not { Length: > 0 } || audio.Length > MaxAudioBytes) throw Unavailable();
            var wav = AsWav(audio);
            logger.LogInformation("Narration audio synthesized: {Chars} chars, {Bytes} bytes in {Ms} ms",
                text.Length, wav.Length, (int)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
            return wav;
        }
        catch (Exception error) when (error is HttpRequestException or OperationCanceledException
                                          or ServiceUnavailableException or JsonException)
        {
            logger.LogWarning("Narration audio failed: status {Status}, {Error} after {Ms} ms", status,
                error.GetType().Name, (int)Stopwatch.GetElapsedTime(started).TotalMilliseconds);
            throw error as ServiceUnavailableException ?? Unavailable();
        }
    }
}
