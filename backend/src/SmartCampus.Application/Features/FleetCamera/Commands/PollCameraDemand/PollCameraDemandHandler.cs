using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetCamera;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Features.FleetCamera.Models;
using SmartCampus.Application.Features.StudentTour;

namespace SmartCampus.Application.Features.FleetCamera.Commands.PollCameraDemand;

/// <summary>
/// ADR-0052 robot poll: records that the robot listens (and, ADR-0056, its headset) and tells it whether anyone needs
/// its camera now, with a Staff wake/sleep press for the headset if one is waiting (handed out once). While a Tour runs
/// on the robot the answer also carries its current stop and narration, for the MC character in the headset, with the
/// time the narration starts and its spoken file, and the robot is asked to poll more often so an arrival reaches the
/// headset well before that time.
/// </summary>
public sealed class PollCameraDemandHandler(
    ICameraDemandStore store,
    IRobotCameraReader robots,
    FleetCameraSettings settings,
    TimeProvider clock,
    IQuestTourStopReader? tourStops = null,
    INarrationSpeech? speech = null,
    NarrationTimingSettings? timing = null) : IRequestHandler<PollCameraDemand, CameraDemand>
{
    /// <summary>Poll interval while a Tour runs: the MC must learn of an arrival within the narration lead-in.</summary>
    public const int TourPollSeconds = 2;

    private readonly NarrationTimingSettings timing = timing ?? new NarrationTimingSettings();

    public async Task<CameraDemand> Handle(PollCameraDemand request, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        store.RecordPoll(request.RobotCode, now);
        if (request.Headset is { } headset) store.RecordHeadset(request.RobotCode, headset, now);
        var facts = await robots.GetAsync(request.RobotCode, ct);
        var (wanted, reason) = CameraDemandRules.Decide(facts?.HasRunningTour ?? false, store.GetLease(request.RobotCode), now);
        var press = store.TakeHeadsetCommand(request.RobotCode, now);
        var tour = facts is { HasRunningTour: true } && tourStops is not null
            ? await tourStops.GetRunningAsync(facts.RobotCode, ct)
            : null;
        return new CameraDemand(wanted, reason,
            tour is null ? settings.PollSeconds : Math.Min(settings.PollSeconds, TourPollSeconds),
            press is null ? null : new HeadsetCommandOrder(press.Id, press.Action),
            tour is null ? null : new QuestTourStop(tour.TourId, tour.Step, tour.IsHeld, tour.VisitId, tour.StopId,
                tour.StopOrder, tour.StopName, tour.NarrationText, NarrationTiming.StartsAt(tour.Step, tour.ArrivedAt, timing),
                AudioUrl(tour)),
            now);
    }

    /// <summary>The same spoken file the Student page plays (ADR-0081), or null when the server voice is off.</summary>
    private string? AudioUrl(QuestTourStopFacts tour) =>
        speech is { Enabled: true } && tour.NarrationRevisionId is { } id && !string.IsNullOrWhiteSpace(tour.NarrationText)
            ? NarrationAudio.PathFor(id) : null;
}
