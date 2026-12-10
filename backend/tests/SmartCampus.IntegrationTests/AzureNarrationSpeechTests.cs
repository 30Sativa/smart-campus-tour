using System.Net;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Infrastructure.Integrations.Speech;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0081: the Azure narration voice, against a fake HTTP handler. No request leaves the machine.</summary>
public sealed class AzureNarrationSpeechTests
{
    private const string Key = "azure-speech-test-key-0001";

    private static AzureSpeechConfiguration Config(string? region = "southeastasia", string? key = Key, string? voice = null) =>
        new(new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["AzureSpeech:Region"] = region,
            ["AzureSpeech:Key"] = key,
            ["AzureSpeech:Voice"] = voice,
        }).Build());

    private static AzureNarrationSpeech Speech(FakeAzure azure, AzureSpeechConfiguration? config = null) =>
        new(new HttpClient(azure), config ?? Config(), NullLogger<AzureNarrationSpeech>.Instance);

    [Fact]
    public void NoRegionAndKey_LeavesItOff()
    {
        var config = Config(null, null);
        Assert.False(config.Enabled);
        Assert.False(new AzureNarrationSpeech(new HttpClient(), config, NullLogger<AzureNarrationSpeech>.Instance).Enabled);
    }

    [Theory]
    [InlineData("southeastasia", null, null)]
    [InlineData(null, Key, null)]
    [InlineData("south east", Key, null)]
    [InlineData("southeastasia", "short", null)]
    [InlineData("southeastasia", Key, "HoaiMy")]
    public void HalfOrInvalidSettings_FailAtStartup(string? region, string? key, string? voice) =>
        Assert.Throws<InvalidOperationException>(() => Config(region, key, voice));

    [Fact]
    public void DefaultVoice_IsHoaiMy()
    {
        var config = Config(" SouthEastAsia ");
        Assert.True(config.Enabled);
        Assert.Equal("vi-VN-HoaiMyNeural", config.Voice);
        Assert.Equal("vi-VN", config.Locale);
        Assert.Equal(new Uri("https://southeastasia.tts.speech.microsoft.com/cognitiveservices/v1"), config.Endpoint);
        Assert.Equal("vi-VN-NamMinhNeural", Config(voice: "vi-VN-NamMinhNeural").Voice);
    }

    [Fact]
    public async Task Synthesize_PostsSsmlWithKeyAndMp3Format()
    {
        var azure = new FakeAzure();
        var audio = await Speech(azure).SynthesizeAsync("Thư viện <A&B> mở cửa.", CancellationToken.None);

        Assert.Equal(FakeAzure.Mp3, audio);
        var request = Assert.Single(azure.Requests);
        Assert.Equal("https://southeastasia.tts.speech.microsoft.com/cognitiveservices/v1", request.Url);
        Assert.Equal(Key, request.Key);
        Assert.Equal(AzureNarrationSpeech.OutputFormat, request.Format);
        Assert.Equal("application/ssml+xml", request.ContentType);
        Assert.Contains("<voice name=\"vi-VN-HoaiMyNeural\">", request.Body);
        Assert.Contains("xml:lang=\"vi-VN\"", request.Body);
        Assert.Contains("Thư viện &lt;A&amp;B&gt; mở cửa.", request.Body);
    }

    [Fact]
    public async Task SameText_GoesToAzureOnce_EvenWhenAskedTogether()
    {
        var azure = new FakeAzure { Delay = TimeSpan.FromMilliseconds(100) };
        var speech = Speech(azure);
        var files = await Task.WhenAll(Enumerable.Range(0, 5).Select(_ => speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None)));
        await speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None);
        await speech.SynthesizeAsync("Đây là AI Lab.", CancellationToken.None);

        Assert.All(files, file => Assert.Equal(FakeAzure.Mp3, file));
        Assert.Equal(2, azure.Requests.Count);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task AzureRefusal_IsUnavailable_AndNotRemembered(HttpStatusCode status)
    {
        var azure = new FakeAzure { Status = status };
        var speech = Speech(azure);
        var error = await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
        Assert.Equal("NARRATION_AUDIO_UNAVAILABLE", error.Code);

        azure.Status = HttpStatusCode.OK;
        Assert.Equal(FakeAzure.Mp3, await speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
        Assert.Equal(2, azure.Requests.Count);
    }

    [Fact]
    public async Task NetworkFailure_IsUnavailable()
    {
        var azure = new FakeAzure { Fail = true };
        await Assert.ThrowsAsync<ServiceUnavailableException>(() =>
            Speech(azure).SynthesizeAsync("Đây là thư viện.", CancellationToken.None));
    }

    [Fact]
    public async Task OneCallerLeaving_DoesNotCancelTheCallOthersWaitFor()
    {
        var azure = new FakeAzure { Delay = TimeSpan.FromMilliseconds(200) };
        var speech = Speech(azure);
        using var leaving = new CancellationTokenSource();
        var first = speech.SynthesizeAsync("Đây là thư viện.", leaving.Token);
        var second = speech.SynthesizeAsync("Đây là thư viện.", CancellationToken.None);
        leaving.Cancel();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => first);
        Assert.Equal(FakeAzure.Mp3, await second);
        Assert.Single(azure.Requests);
    }

    private sealed record SeenRequest(string Url, string? Key, string? Format, string? ContentType, string Body);

    private sealed class FakeAzure : HttpMessageHandler
    {
        public static readonly byte[] Mp3 = [0xFF, 0xF3, 0x44, 0xC4];

        public HttpStatusCode Status { get; set; } = HttpStatusCode.OK;
        public TimeSpan Delay { get; init; }
        public bool Fail { get; init; }
        public List<SeenRequest> Requests { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            var seen = new SeenRequest(request.RequestUri!.ToString(),
                request.Headers.TryGetValues("Ocp-Apim-Subscription-Key", out var key) ? key.Single() : null,
                request.Headers.TryGetValues("X-Microsoft-OutputFormat", out var format) ? format.Single() : null,
                request.Content?.Headers.ContentType?.MediaType,
                request.Content is null ? "" : await request.Content.ReadAsStringAsync(ct));
            lock (Requests) Requests.Add(seen);
            if (Delay > TimeSpan.Zero) await Task.Delay(Delay, ct);
            if (Fail) throw new HttpRequestException("connection refused");
            return new HttpResponseMessage(Status) { Content = new ByteArrayContent(Status == HttpStatusCode.OK ? Mp3 : []) };
        }
    }
}
