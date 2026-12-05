using System.Security.Cryptography;
using System.Text;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// Where the relay should play the fallback video from. <paramref name="Segment"/> changes each time the Operator chooses
/// a POI (the choice's event id as 32 hex digits) and is <c>start</c> before a choice; <paramref name="StartSeconds"/> is
/// the chosen POI's mark, null before a choice or when that POI no longer has a mark (the recording plays from 0).
/// </summary>
public sealed record FallbackVideoPosition(RelayDecision Decision, string? Segment = null, int? StartSeconds = null)
{
    /// <summary>One line the publisher script reads: <c>&lt;segment&gt; &lt;seconds|-&gt;</c>.</summary>
    public string Line => $"{Segment} {(StartSeconds is { } s ? s.ToString(System.Globalization.CultureInfo.InvariantCulture) : "-")}";
}

/// <summary>
/// ADR-0075 stage 2: asked by the relay host's fallback publisher, with the relay key, when it starts and then every few
/// seconds while it runs. The publisher starts ffmpeg at <see cref="FallbackVideoPosition.StartSeconds"/> and restarts it
/// there when the <see cref="FallbackVideoPosition.Segment"/> changes. The robot's progress does not move the recording:
/// only the Operator's choice does (update 2026-12-04). Read-only: not an ICommand.
/// </summary>
public sealed record GetFallbackVideoPositionQuery(string? RelayKey, string? Path) : IRequest<FallbackVideoPosition>;

public sealed class GetFallbackVideoPositionQueryHandler(StreamRelaySettings relay, IStreamEntitlementReader reader)
    : IRequestHandler<GetFallbackVideoPositionQuery, FallbackVideoPosition>
{
    public const string BeforeChoice = "start";

    public async Task<FallbackVideoPosition> Handle(GetFallbackVideoPositionQuery query, CancellationToken ct)
    {
        if (!relay.Enabled || !CryptographicOperations.FixedTimeEquals(
                SHA256.HashData(Encoding.UTF8.GetBytes(query.RelayKey ?? string.Empty)), SHA256.HashData(Encoding.UTF8.GetBytes(relay.Key!))))
            return new(RelayDecision.UnknownCaller);
        if (!FallbackPaths.TryParse(query.Path, out var tourId) ||
            await reader.RunningTourFallbackSelectionAsync(tourId, ct) is not { } tour)
            return new(RelayDecision.Deny);
        return tour.SelectionEventId is { } id
            ? new(RelayDecision.Allow, id.ToString("x32", System.Globalization.CultureInfo.InvariantCulture), StartSeconds(tour))
            : new(RelayDecision.Allow, BeforeChoice);
    }

    /// <summary>The mark of the POI the Operator chose, in the Tour's current video; null without one.</summary>
    public static int? StartSeconds(FallbackVideoSelection tour)
    {
        if (TourFallbackVideoPoi.Parse(tour.SelectionJson) is not { } chosen) return null;
        var marks = TourFallbackVideoMarks.For(TourFallbackVideoMarks.Parse(tour.MarksJson), tour.VideoUrl);
        return marks.FirstOrDefault(m => m.RevisionStopId == chosen.RevisionStopId)?.StartSeconds;
    }
}
