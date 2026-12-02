using System.Security.Cryptography;
using System.Text;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// Where the relay should play the fallback video from. <paramref name="Segment"/> changes each time the robot reaches a
/// POI (a new stop visit) and is <c>start</c> before the first one; <paramref name="StartSeconds"/> is the mark of the
/// POI the robot is at or driving to, null when that POI has no mark (or there is none yet).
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
        return new(RelayDecision.Allow, tour.CurrentStopVisitId?.ToString("N") ?? BeforeFirstPoi, StartSeconds(tour));
    }

    /// <summary>
    /// The POI the robot is driving to, otherwise the one it last reached (observing it, paused, or returning to the end).
    /// The segment only changes on arrival, so a leg keeps playing the previous POI's footage (the drive there) until the
    /// robot is at the next POI; a publisher started mid-leg begins at the POI it is heading for.
    /// </summary>
    public static int? StartSeconds(FallbackVideoRuntime tour)
    {
        var stop = tour.CurrentStep == TourRuntime.Navigating && tour.CurrentRevisionStopId is { } target
            ? target
            : tour.LastArrivedRevisionStopId;
        if (stop is null) return null;
        var marks = TourFallbackVideoMarks.For(TourFallbackVideoMarks.Parse(tour.MarksJson), tour.VideoUrl);
        return marks.FirstOrDefault(m => m.RevisionStopId == stop)?.StartSeconds;
    }
}
