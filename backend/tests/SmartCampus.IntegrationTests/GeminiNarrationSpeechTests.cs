using System.Net;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Infrastructure.Integrations.Speech;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0088: the Gemini narration voice, against a fake HTTP handler. No request leaves the machine.</summary>
public sealed class GeminiNarrationSpeechTests
{
    private const string Key = "gemini-speech-test-key-000001";

    private static readonly byte[] Wav =
        [.. "RIFF"u8.ToArray(), 40, 0, 0, 0, .. "WAVE"u8.ToArray(), .. "fmt "u8.ToArray(), 1, 2, 3, 4];

    private static GeminiSpeechConfiguration Config(string? key = Key, string? model = null, string? voice = null,
        string? style = null) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["GeminiSpeech:Key"] = key,
            ["GeminiSpeech:Model"] = model,
            ["GeminiSpeech:Voice"] = voice,
            ["GeminiSpeech:Style"] = style,
        }).Build());

    private static GeminiNarrationSpeech Speech(FakeGemini gemini, GeminiSpeechConfiguration? config = null) =>
        new(new HttpClient(gemini), config ?? Config(), NullLogger<GeminiNarrationSpeech>.Instance);

    [Fact]
    public void NoKey_LeavesItOff()
    {
        var config = Config(null);
        Assert.False(config.Enabled);
        Assert.False(new GeminiNarrationSpeech(new HttpClient(), config, NullLogger<GeminiNarrationSpeech>.Instance).Enabled);
    }

    [Theory]
    [InlineData("short", null, null)]
    [InlineData(Key, "gpt-4o", null)]
    [InlineData(Key, "gemini-3.8-flash", null)]
    [InlineData(Key, null, "charon")]
    [InlineData(Key, null, "Charon Neural")]
    public void InvalidSettings_FailAtStartup(string? key, string? model, string? voice) =>
        Assert.Throws<InvalidOperationException>(() => Config(key, model, voice));

    [Fact]
    public void TooLongStyle_FailsAtStartup() =>
        Assert.Throws<InvalidOperationException>(() => Config(style: new string('a', GeminiSpeechConfiguration.MaxStyleLength + 1)));

    [Fact]
    public void Defaults_AreCharonOnFlashTts_AndTheVoiceSendsWav()
    {
        var config = Config($"  {Key}  ");
        Assert.True(config.Enabled);
        Assert.Equal(Key, config.Key);
        Assert.Equal("Charon", config.Voice);
        Assert.Equal("gemini-3.8-flash-tts", config.Model);
        Assert.Equal(GeminiSpeechConfiguration.DefaultStyle, config.Style);
        // The default asks for a native Vietnamese speaker, else the multilingual voice reads with a foreign accent.
        Assert.Contains("Người Việt bản xứ", GeminiSpeechConfiguration.DefaultStyle);
        Assert.True(GeminiSpeechConfiguration.DefaultStyle.Length <= GeminiSpeechConfiguration.MaxStyleLength);
        Assert.Equal("Kore", Config(voice: "Kore").Voice);
        Assert.Equal("gemini-3.8-flash-lite-tts", Config(model: "gemini-3.8-flash-lite-tts").Model);
        INarrationSpeech speech = Speech(new FakeGemini(), config);
        Assert.Equal("audio/wav", speech.MediaType);
    }

    [Fact]
    public async Task Synthesize_PostsTheInteractionWithKeyVoiceAndStyle()
    {
        var gemini = new FakeGemini();
        var audio = await Speech(gemini).SynthesizeAsync("Thư viện \"A&B\" mở cửa.", CancellationToken.None);

        Assert.Equal(Wav, audio);
        var request = Assert.Single(gemini.Requests);
        Assert.Equal("https://generativelanguage.googleapis.com/v1beta/interactions", request.Url);
        Assert.Equal(Key, request.Key);
        var body = JsonNode.Parse(request.Body)!;
        Assert.Equal("gemini-3.8-flash-tts", body["model"]!.GetValue<string>());
        Assert.Equal("audio", body["response_format"]!["type"]!.GetValue<string>());
        Assert.Equal("Charon", body["generation_config"]!["speech_config"]![0]!["voice"]!.GetValue<string>());
        var text = body["input"]![0]!["content"]![0]!;
        Assert.Equal("Thư viện \"A&B\" mở cửa.", text["text"]!.GetValue<string>());
        Assert.Equal(GeminiSpeechConfiguration.DefaultStyle, text["annotations"]![0]!["style"]!.GetValue<string>());
    }

    [Fact]
    public async Task RawPcm_IsWrappedAsMonoWav()
    {
        byte[] pcm = [1, 0, 2, 0, 3, 0];
        var gemini = new FakeGemini { Audio = pcm };
        var wav = await Speech(gemini).SynthesizeAsync("Đây là thư viện.", CancellationToken.None);

        Assert.Equal(44 + pcm.Length, wav.Length);
        Assert.Equal("RIFF"u8.ToArray(), wav[..4]);
        Assert.Equal("WAVE"u8.ToArray(), wav[8..12]);
        Assert.Equal(1, BitConverter.ToInt16(wav, 22)); // mono
        Assert.Equal(GeminiNarrationSpeech.SampleRate, BitConverter.ToInt32(wav, 24));
        Assert.Equal(16, BitConverter.ToInt16(wav, 34));
        Assert.Equal(pcm.Length, BitConverter.ToInt32(wav, 40));
        Assert.Equal(pcm, wav[44..]);
    }

    [Fact]
    public void AudioOf_TakesTheLastModelOutputAudio()
    {
        var answer = JsonNode.Parse("""
            {"steps":[
              {"type":"user_input","content":[{"type":"audio","data":"AAAA"}]},
              {"type":"model_output","content":[{"type":"text","text":"hi"},{"type":"audio","data":"AQID"}]},
              {"type":"model_output","content":[{"type":"audio","data":"BAUG"}]}
            ]}
            """);
        Assert.Equal(new byte[] { 4, 5, 6 }, GeminiNarrationSpeech.AudioOf(answer));
        Assert.Null(GeminiNarrationSpeech.AudioOf(JsonNode.Parse("""{"steps":[]}""")));
        Assert.Null(GeminiNarrationSpeech.AudioOf(JsonNode.Parse("""{"steps":[{"type":"model_output","content":[{"type":"audio","data":"!!"}]}]}""")));
    }

    [Theory]
    [InlineData("""[{"steps":[]}]""")]
    [InlineData("""{"steps":{"type":"model_output"}}""")]
    [InlineData("""{"steps":["model_output",7,null]}""")]
    [InlineData("""{"steps":[{"type":"model_output","content":"AQID"}]}""")]
    [InlineData("""{"steps":[{"type":"model_output","content":[null,"audio",{"type":["audio"],"data":"AQID"}]}]}""")]
    [InlineData("""{"steps":[{"type":"model_output","content":[{"type":"audio","data":{"b64":"AQID"}}]}]}""")]
    [InlineData("""{"steps":[{"type":"model_output","content":[{"type":"audio","data":""}]}]}""")]
    [InlineData("""42""")]
    public void AudioOf_OddShapes_ReadAsNoAudio(string answer) =>
        Assert.Null(GeminiNarrationSpeech.AudioOf(JsonNode.Parse(answer)));

    [Fact]
    public void AudioOf_StepWithoutType_StillCounts() =>
        Assert.Equal(new byte[] { 1, 2, 3 },
            GeminiNarrationSpeech.AudioOf(JsonNode.Parse("""{"steps":[{"content":[{"type":"audio","data":"AQID"}]}]}""")));

    [Theory]
    [InlineData("""[{"steps":[]}]""")]
    [InlineData("""{"steps":["model_output"]}""")]
    [InlineData("""{"steps":[{"type":"model_output","content":[{"type":"audio","data":{"b64":"AQID"}}]}]}""")]
    public async Task OddAnswer_IsUnavailable_NotACrash(string answer)
    {
        var gemini = new FakeGemini { Answer = answer };
        var error = await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            Speech(gemini).SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
        Assert.Equal("NARRATION_AUDIO_UNAVAILABLE", error.Code);
    }

    [Fact]
    public async Task SameText_GoesToGeminiOnce_EvenWhenAskedTogether()
    {
        var gemini = new FakeGemini { Delay = TimeSpan.FromMilliseconds(100) };
        var speech = Speech(gemini);
        var files = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None)));
        await speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None);
        await speech.SynthesizeAsync("Đây là AI Lab.", CancellationToken.None);

        Assert.All(files, file => Assert.Equal(Wav, file));
        Assert.Equal(2, gemini.Requests.Count);
    }

    [Theory]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task GeminiRefusal_IsUnavailable_AndNotRemembered(HttpStatusCode status)
    {
        var gemini = new FakeGemini { Status = status };
        var speech = Speech(gemini);
        var error = await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
        Assert.Equal("NARRATION_AUDIO_UNAVAILABLE", error.Code);

        gemini.Status = HttpStatusCode.OK;
        Assert.Equal(Wav, await speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
        Assert.Equal(2, gemini.Requests.Count);
    }

    [Theory]
    [InlineData("""{"steps":[{"type":"model_output","content":[{"type":"text","text":"no audio"}]}]}""")]
    [InlineData("not json")]
    [InlineData("""{"steps":[{"type":"model_output","content":[{"type":"audio","data":42}]}]}""")]
    public async Task AnswerWithoutAudio_IsUnavailable(string answer)
    {
        var gemini = new FakeGemini { Answer = answer };
        await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            Speech(gemini).SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
    }

    [Fact]
    public async Task NetworkFailure_IsUnavailable()
    {
        var gemini = new FakeGemini { Fail = true };
        await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            Speech(gemini).SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
    }

    [Fact]
    public async Task OneCallerLeaving_DoesNotCancelTheCallOthersWaitFor()
    {
        var gemini = new FakeGemini { Delay = TimeSpan.FromMilliseconds(200) };
        var speech = Speech(gemini);
        using var leaving = new CancellationTokenSource();
        var first = speech.SynthesizeAsync("Đây là thư viện.", leaving.Token);
        var second = speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None);
        leaving.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => first);
        Assert.Equal(Wav, await second);
        Assert.Single(gemini.Requests);
    }

    private sealed record SeenRequest(string Url, string? Key, string Body);

    private sealed class FakeGemini : HttpMessageHandler
    {
        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
        public byte[] Audio { get; init; } = Wav;
        public string? Answer { get; init; }
        public TimeSpan Delay { get; init; }
        public bool Fail { get; init; }
        public List<SeenRequest> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var seen = new SeenRequest(request.RequestUri!.ToString(),
                request.Headers.TryGetValues("x-goog-api-key", out var key) ? key.Single() : null,
                request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct));
            lock (Requests) Requests.Add(seen);
            if (Delay > TimeSpan.Zero) await Task.Delay(Delay, ct);
            if (Fail) throw new HttpRequestException("connection refused");
            var answer = Answer ?? $$"""
                {"id":"i-1","steps":[{"type":"model_output","content":[{"type":"audio","mime_type":"audio/wav","data":"{{Convert.ToBase64String(Audio)}}"}]}]}
                """;
            return new HttpResponseMessage(Status) { Content = new StringContent(Status == HttpStatusCode.OK ? answer : "{}") };
        }
    }
}
