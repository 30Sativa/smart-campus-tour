using System.Security.Cryptography;
using System.Text;
using SmartCampus.Application.Common.Abstractions.Assistant;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.StudentTour;
using SmartCampus.Application.Features.StudentTour.Queries.GetNarrationAudio;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourView;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class StudentTourViewTests
{
    private static readonly Guid TourId = Guid.NewGuid();
    private static readonly Guid LibraryId = Guid.NewGuid();
    private static readonly Guid LabId = Guid.NewGuid();

    private static readonly Guid LibraryNarrationId = Guid.NewGuid();

    private static StudentTourViewData Data(string state, string? step = null, string? status = null,
        Guid? current = null, Guid? last = null, bool held = false, string? audio = null, bool versioned = false) =>
        new(state, step, status, held, current, last,
        [
            new StudentTourStopData(1, LibraryId, "Thư viện", "Ba tầng.", "Đây là thư viện.", audio, 40, 120,
                versioned ? LibraryNarrationId : null),
            new StudentTourStopData(2, LabId, "AI Lab", null, null, null, null, 90, versioned ? Guid.NewGuid() : null),
        ]);

    private static GetStudentTourViewQueryHandler Handler(FakeAccess access, FakeReader reader, bool enabled = true,
        bool speech = false) =>
        new(access, reader, new FakeCodes(), new InvitationSettings(enabled, 24), TimeProvider.System, new NoVotingRoute(),
            new FakeSpeech { Enabled = speech }, new NarrationTimingSettings());

    [Fact]
    public async Task StopPositionsAndMapKey_ArePassedOnForTheTwin()
    {
        var data = Data("RUNNING");
        data = data with
        {
            MapKey = "campus-f1",
            Stops = [data.Stops[0] with { Position = new StudentTourPosition(1.5m, -2.25m, 0.785m) }, data.Stops[1]],
        };
        var view = await Handler(new FakeAccess(), new FakeReader { Data = data })
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal("campus-f1", view.MapKey);
        Assert.Equal(new StudentTourPosition(1.5m, -2.25m, 0.785m), view.Stops[0].Position);
        Assert.Null(view.Stops[1].Position); // unknown pose stays null, never (0, 0)
    }

    [Fact]
    public async Task ScannedMapMetadata_IsPassedOn_InAnyTourState()
    {
        var map = new StudentTourMap(384, 256, 0.05m, -9.6m, -6.4m, 0m, false, 0.65m, 0.196m, "ab12");
        var view = await Handler(new FakeAccess(), new FakeReader { Data = Data("READY") with { MapKey = "campus-f1", Map = map } })
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal(map, view.Map); // ADR-0099: the waiting room draws the route on it before the Tour runs
    }

    [Fact]
    public async Task UploadedModelAndItsFit_ArePassedOn_AndStayNullWithoutOne()
    {
        var model = new StudentTourModel("https://res.cloudinary.com/demo/image/upload/smartcampus/map-models/ab", 0.5, 1.02, 3.1, -4.2, 0.8);
        var withModel = await Handler(new FakeAccess(), new FakeReader { Data = Data("READY") with { Model = model } })
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);
        var running = await Handler(new FakeAccess(), new FakeReader { Data = Data("RUNNING") with { Model = model } })
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);
        var without = await Handler(new FakeAccess(), new FakeReader { Data = Data("READY") })
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal(model, withModel.Model); // ADR-0100: the Viewer's 3D Twin loads it and applies the fit
        Assert.Equal(model, running.Model);
        Assert.Null(without.Model);
    }

    [Fact]
    public async Task MapKey_IsNull_WhenTheReaderDoesNotKnowIt_EvenBeforeTheTourRuns()
    {
        var view = await Handler(new FakeAccess(), new FakeReader { Data = Data("READY") })
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Null(view.MapKey);
        Assert.All(view.Stops, stop => Assert.Null(stop.Position));
    }

    [Fact]
    public async Task VersionedStop_WithServerVoice_GetsItsNarrationAudioPath_OnlyWhenItHasText()
    {
        var reader = new FakeReader { Data = Data("RUNNING", versioned: true) };
        var view = await Handler(new FakeAccess(), reader, speech: true)
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal($"/api/narration-audio/{LibraryNarrationId:D}", view.Stops[0].AudioUrl);
        Assert.Null(view.Stops[1].AudioUrl); // no narration text: nothing to read
    }

    [Theory]
    [InlineData("OBSERVING", true)]
    [InlineData("NAVIGATING", false)] // the robot left: no narration is due
    public async Task NarrationStartsAt_IsTheArrivalPlusTheLeadIn_WhileTheRobotPresentsTheStop(string step, bool due)
    {
        var arrived = DateTimeOffset.UtcNow.AddSeconds(-2);
        var reader = new FakeReader { Data = Data("RUNNING", step: step, current: LibraryId) with { ArrivedAt = arrived } };
        var before = DateTimeOffset.UtcNow;
        var view = await new GetStudentTourViewQueryHandler(new FakeAccess(), reader, new FakeCodes(),
                new InvitationSettings(true, 24), TimeProvider.System, new NoVotingRoute(), new FakeSpeech(),
                new NarrationTimingSettings(5))
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal(due ? arrived.AddSeconds(5) : null, view.Progress!.NarrationStartsAt);
        Assert.InRange(view.ServerTime!.Value, before, DateTimeOffset.UtcNow);
    }

    [Fact]
    public async Task NarrationStartsAt_IsUnknown_WithoutARecordedArrival()
    {
        var reader = new FakeReader { Data = Data("RUNNING", step: "OBSERVING", current: LibraryId) };
        var view = await Handler(new FakeAccess(), reader).Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Null(view.Progress!.NarrationStartsAt);
    }

    [Theory]
    [InlineData(-1)]
    [InlineData(31)]
    public void NarrationLeadIn_OutsideZeroToThirtySeconds_IsRefusedAtStartup(int seconds) =>
        Assert.Throws<InvalidOperationException>(() => new NarrationTimingSettings(seconds));

    [Fact]
    public async Task VersionedStop_WithoutServerVoice_LeavesTheBrowserVoice()
    {
        var reader = new FakeReader { Data = Data("RUNNING", versioned: true) };
        var view = await Handler(new FakeAccess(), reader).Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.All(view.Stops, stop => Assert.Null(stop.AudioUrl));
    }

    [Fact]
    public async Task PreparedAudioFile_WinsOverTheServerVoice()
    {
        var reader = new FakeReader { Data = Data("RUNNING", audio: "https://cdn.example.edu/a.mp3", versioned: true) };
        var view = await Handler(new FakeAccess(), reader, speech: true)
            .Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal("https://cdn.example.edu/a.mp3", view.Stops[0].AudioUrl);
    }

    [Fact]
    public async Task NarrationAudio_ReadsTheApprovedText()
    {
        var speech = new FakeSpeech { Enabled = true };
        var reader = new FakeReader { ApprovedText = "Đây là thư viện." };
        var audio = await new GetNarrationAudioQueryHandler(reader, speech)
            .Handle(new GetNarrationAudioQuery(LibraryNarrationId), CancellationToken.None);

        Assert.Equal(new byte[] { 1, 2, 3 }, audio.Audio);
        Assert.Equal("audio/wav", audio.MediaType);
        Assert.Equal(["Đây là thư viện."], speech.Spoken);
        Assert.Equal([LibraryNarrationId], reader.NarrationLookups);
    }

    [Theory]
    [InlineData(true, null)] // a draft, discarded or unknown revision
    [InlineData(true, "  ")]
    [InlineData(false, "Đây là thư viện.")] // no server voice configured
    public async Task NarrationAudio_IsNotFound_WithoutApprovedTextOrVoice(bool enabled, string? text)
    {
        var speech = new FakeSpeech { Enabled = enabled };
        var handler = new GetNarrationAudioQueryHandler(new FakeReader { ApprovedText = text }, speech);
        var error = await Assert.ThrowsAsync<NotFoundException>(() =>
            handler.Handle(new GetNarrationAudioQuery(LibraryNarrationId), CancellationToken.None));

        Assert.Equal("NARRATION_AUDIO_NOT_FOUND", error.Code);
        Assert.Empty(speech.Spoken);
    }

    [Fact]
    public async Task ValidSession_ReturnsStopsInOrder_AndNoProgressBeforeTheTourRuns()
    {
        var reader = new FakeReader { Data = Data("SCHEDULED", step: "NAVIGATING", current: LibraryId) };
        var view = await Handler(new FakeAccess(), reader).Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal(new[] { 1, 2 }, view.Stops.Select(s => s.Order));
        Assert.Equal("Thư viện", view.Stops[0].Name);
        Assert.Equal("Đây là thư viện.", view.Stops[0].NarrationText);
        Assert.Equal(120, view.Stops[0].DwellSeconds);
        Assert.Null(view.Progress);
    }

    [Fact]
    public async Task RunningTour_CopiesItsProgressColumns()
    {
        var reader = new FakeReader { Data = Data("RUNNING", "OBSERVING", "NEEDS_ASSISTANCE", LabId, LibraryId, held: true) };
        var view = await Handler(new FakeAccess(), reader).Handle(new GetStudentTourViewQuery(TourId, "token"), CancellationToken.None);

        Assert.Equal(new StudentTourProgress("OBSERVING", LabId, LibraryId, true, true), view.Progress);
    }

    [Theory]
    [InlineData(null, true, true)]
    [InlineData("", true, true)]
    [InlineData("token", false, true)]
    [InlineData("token", true, false)]
    public async Task MissingCookie_DisabledInvitations_OrClosedSession_AreUnauthorized(string? token, bool enabled, bool sessionOpen)
    {
        var access = new FakeAccess();
        if (!sessionOpen) access.Access = null;
        var reader = new FakeReader { Data = Data("RUNNING") };
        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            Handler(access, reader, enabled).Handle(new GetStudentTourViewQuery(TourId, token), CancellationToken.None));
        Assert.Equal(0, reader.Loads);
    }

    [Theory]
    [InlineData("https://cdn.example.edu/audio/thu-vien.mp3", "https://cdn.example.edu/audio/thu-vien.mp3")]
    [InlineData("/audio/thu-vien.mp3", "/audio/thu-vien.mp3")]
    [InlineData("  /audio/a.mp3 ", "/audio/a.mp3")]
    [InlineData("http://cdn.example.edu/a.mp3", null)]
    [InlineData("javascript:alert(1)", null)]
    [InlineData("//evil.example/a.mp3", null)]
    [InlineData("https://user:pass@cdn.example.edu/a.mp3", null)]
    [InlineData("audio/a.mp3", null)]
    [InlineData("   ", null)]
    public void AudioUrl_IsPassedOnOnlyWhenHttpsOrSameSitePath(string url, string? expected) =>
        Assert.Equal(expected, GetStudentTourViewQueryHandler.SafeAudioUrl(url));

    private sealed class FakeReader : IStudentTourViewReader
    {
        public StudentTourViewData? Data { get; set; }
        public int Loads { get; private set; }

        public Task<StudentTourViewData?> LoadAsync(Guid tourId, CancellationToken ct)
        {
            Loads++;
            return Task.FromResult(Data);
        }

        public Task<AssistantPoi?> FindCurrentPoiAsync(Guid tourId, CancellationToken ct) => throw new NotSupportedException();

        public string? ApprovedText { get; set; }
        public List<Guid> NarrationLookups { get; } = [];

        public Task<string?> FindApprovedNarrationTextAsync(Guid narrationRevisionId, CancellationToken ct)
        {
            NarrationLookups.Add(narrationRevisionId);
            return Task.FromResult(ApprovedText);
        }
    }

    private sealed class FakeSpeech : INarrationSpeech
    {
        public bool Enabled { get; init; }
        public string MediaType => "audio/wav";
        public List<string> Spoken { get; } = [];

        public Task<byte[]> SynthesizeAsync(string text, CancellationToken ct)
        {
            Spoken.Add(text);
            return Task.FromResult(new byte[] { 1, 2, 3 });
        }
    }

    private sealed class FakeAccess : IStudentAccessRepository
    {
        public StudentQuestionAccess? Access { get; set; } = new(Guid.NewGuid(), "SCHEDULED", "INDIVIDUAL");

        public Task<StudentQuestionAccess?> FindQuestionAccessAsync(Guid tourId, byte[] tokenHash, DateTimeOffset now,
            CancellationToken ct) => Task.FromResult(Access);

        public Task<Guid?> FindInvitationIdAsync(Guid tourId, byte[] codeHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid?> FindSessionInvitationIdAsync(Guid tourId, byte[] tokenHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid?> FindDeviceInvitationIdAsync(Guid tourId, byte[] deviceTokenHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Invitation?> LoadAsync(Guid invitationId, CancellationToken ct) => throw new NotSupportedException();
        public Task CloseExpiredAsync(Guid invitationId, DateTimeOffset now, CancellationToken ct) => throw new NotSupportedException();
        public void Add(BrowserSession session) => throw new NotSupportedException();
        public Task<bool> HasEnteredAsync(Guid invitationId, CancellationToken ct) => throw new NotSupportedException();
        public void AddAudit(AuditLog audit) => throw new NotSupportedException();
    }

    /// <summary>None of these routes lets Viewers choose the next stop (ADR-0065), so the view has no ballot.</summary>
    private sealed class NoVotingRoute : ITourVoteRepository
    {
        public Task<TourVotingRoute?> FindVotingRouteAsync(Guid tourId, CancellationToken ct) => Task.FromResult<TourVotingRoute?>(null);
        public Task<TourVotingRecords> LoadAsync(Guid tourId, Guid? stopVisitId, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid?> FindVoterRowAsync(Guid tourId, byte[] tokenHash, DateTimeOffset now, CancellationToken ct) => throw new NotSupportedException();
        public void Add(TourStopVisit visit) => throw new NotSupportedException();
        public void Add(TourStopVote vote) => throw new NotSupportedException();
        public void Add(TourStopLock stopLock) => throw new NotSupportedException();
    }

    private sealed class FakeCodes : IInvitationCodeService
    {
        public byte[] Hash(string code) => SHA256.HashData(Encoding.UTF8.GetBytes(code));
        public InvitationCode Create(Guid invitationId, int version) => throw new NotSupportedException();
        public string Reveal(Guid invitationId, int version, byte[] protectedCode) => throw new NotSupportedException();
    }
}
