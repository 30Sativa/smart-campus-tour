using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.StudentTour;
using SmartCampus.Application.Features.Tours.Narration;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0080 amendment: the current stop's narration the Operator's recorder mixes into the fallback recording.</summary>
public sealed class TourNarrationNowTests
{
    private static readonly Guid LibraryId = Guid.NewGuid();
    private static readonly Guid LabId = Guid.NewGuid();
    private static readonly Guid LibraryNarrationId = Guid.NewGuid();
    private static readonly DateTimeOffset Now = new(2026, 12, 5, 3, 0, 0, TimeSpan.Zero);
    private static readonly NarrationTimingSettings Timing = new(5);

    private static StudentTourViewData Data(string state = "RUNNING", string? step = "OBSERVING", Guid? current = null,
        string? audio = null, DateTimeOffset? arrivedAt = null) =>
        new(state, step, "NORMAL", false, current ?? LibraryId, null,
        [
            new StudentTourStopData(1, LibraryId, "Thư viện", null, "Đây là thư viện.", audio, 40, 120, LibraryNarrationId),
            new StudentTourStopData(2, LabId, "AI Lab", null, null, null, null, 90, Guid.NewGuid()),
        ], ArrivedAt: arrivedAt);

    [Fact]
    public void AtAStop_WithTheServerVoice_GivesItsFileAndTheNarrationClock()
    {
        var arrived = Now.AddSeconds(-20);
        var view = TourNarrationNow.For(Data(arrivedAt: arrived), speechEnabled: true, Timing, Now);

        Assert.NotNull(view);
        Assert.Equal(LibraryId, view.PoiId);
        Assert.Equal($"/api/narration-audio/{LibraryNarrationId:D}", view.AudioUrl);
        Assert.Equal(arrived.AddSeconds(5), view.StartsAt);
        Assert.Equal(Now, view.ServerTime);
    }

    [Fact]
    public void ThePoisOwnFile_ComesBeforeTheServerVoice()
    {
        var view = TourNarrationNow.For(Data(audio: "https://cdn.example.edu/thu-vien.mp3"), speechEnabled: true, Timing, Now);
        Assert.Equal("https://cdn.example.edu/thu-vien.mp3", view!.AudioUrl);
        Assert.Null(view.StartsAt);
    }

    [Theory]
    [InlineData("RUNNING", "NAVIGATING")]
    [InlineData("RUNNING", "INITIALIZING")]
    [InlineData("COMPLETED", "OBSERVING")]
    public void OutsideAStopBeingPresented_ThereIsNoNarration(string state, string step) =>
        Assert.Null(TourNarrationNow.For(Data(state, step), speechEnabled: true, Timing, Now));

    [Fact]
    public void WithoutAFileToPlay_ThereIsNoNarration()
    {
        // No server voice: Students hear the browser voice, which a recording cannot take.
        Assert.Null(TourNarrationNow.For(Data(), speechEnabled: false, Timing, Now));
        // A stop without narration text has no server voice file either.
        Assert.Null(TourNarrationNow.For(Data(current: LabId), speechEnabled: true, Timing, Now));
        Assert.Null(TourNarrationNow.For(null, speechEnabled: true, Timing, Now));
    }
}
