using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// Where the relay should play the fallback video from. For Operator-selected playback, <paramref name="Segment"/>
/// identifies the switch and stays stable as the robot moves; <paramref name="StartSeconds"/> is the selected POI mark.
/// Legacy switch events without selection retain robot-derived positioning.
/// </summary>
public sealed record FallbackVideoPosition(RelayDecision Decision, string? Segment = null, int? StartSeconds = null)
{
    /// <summary>One line the publisher script reads: <c>&lt;segment&gt; &lt;seconds|-&gt;</c>.</summary>
    public string Line => $"{Segment} {(StartSeconds is { } s ? s.ToString(System.Globalization.CultureInfo.InvariantCulture) : "-")}";
}

/// <summary>
/// ADR-0075 stage 2: asked by the relay host's fallback publisher, with the relay key, when it starts and then every few
/// seconds while it runs. The publisher starts ffmpeg at <see cref="FallbackVideoPosition.StartSeconds"/> and restarts it
/// there when the <see cref="FallbackVideoPosition.Segment"/> changes. Read-only: not an ICommand.
/// </summary>
public sealed record GetFallbackVideoPositionQuery(string? RelayKey, string? Path) : IRequest<FallbackVideoPosition>;

public sealed class GetFallbackVideoPositionQueryHandler(StreamRelaySettings relay, IStreamEntitlementReader reader)
    : IRequestHandler<GetFallbackVideoPositionQuery, FallbackVideoPosition>
{
    public const string BeforeFirstPoi = "start";

    public async Task<FallbackVideoPosition> Handle(GetFallbackVideoPositionQuery query, CancellationToken ct)
    {
        if (!relay.Enabled || !CryptographicOperations.FixedTimeEquals(
                SHA256.HashData(Encoding.UTF8.GetBytes(query.RelayKey ?? string.Empty)), SHA256.HashData(Encoding.UTF8.GetBytes(relay.Key!))))
            return new(RelayDecision.UnknownCaller);
        if (!FallbackPaths.TryParse(query.Path, out var tourId) ||
            await reader.RunningTourFallbackRuntimeAsync(tourId, ct) is not { } tour)
            return new(RelayDecision.Deny);
        // A Staff-selected switch stays on one segment as the robot moves: playback continues naturally.
        if (Selection(tour) is { } selected)
            return new(RelayDecision.Allow, tour.VideoSwitchId!.Value.ToString("x32", System.Globalization.CultureInfo.InvariantCulture), selected.StartSeconds);
        return new(RelayDecision.Allow, tour.CurrentStopVisitId?.ToString("N") ?? BeforeFirstPoi, StartSeconds(tour));
    }

    /// <summary>The selection saved by the Operator, valid only for its original video.</summary>
    private static FallbackVideoSelection? Selection(FallbackVideoRuntime tour)
    {
        if (tour.VideoSwitchId is null || tour.VideoSwitchJson is null) return null;
        var selection = JsonSerializer.Deserialize<FallbackVideoSelection>(tour.VideoSwitchJson);
        return selection?.VideoUrl == tour.VideoUrl ? selection : null;
    }

    /// <summary>The Operator-selected mark, with robot-derived positioning for legacy switch events only.</summary>
    public static int? StartSeconds(FallbackVideoRuntime tour)
    {
        if (Selection(tour) is { } selected) return selected.StartSeconds;
        var stop = tour.CurrentStep == TourRuntime.Navigating && tour.CurrentRevisionStopId is { } target
            ? target
            : tour.LastArrivedRevisionStopId;
        if (stop is null) return null;
        var marks = TourFallbackVideoMarks.For(TourFallbackVideoMarks.Parse(tour.MarksJson), tour.VideoUrl);
        return marks.FirstOrDefault(m => m.RevisionStopId == stop)?.StartSeconds;
    }
}
