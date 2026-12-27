using System.Security.Cryptography;
using System.Text;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.StreamRelay.Queries.AuthorizeRelay;
using SmartCampus.Application.Features.Tours.VideoMode;

namespace SmartCampus.Application.Features.StreamRelay.Queries.GetFallbackVideoPosition;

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
