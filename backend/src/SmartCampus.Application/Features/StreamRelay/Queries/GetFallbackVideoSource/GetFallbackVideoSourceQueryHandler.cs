using System.Security.Cryptography;
using System.Text;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.StreamRelay.Queries.AuthorizeRelay;

namespace SmartCampus.Application.Features.StreamRelay.Queries.GetFallbackVideoSource;

public sealed class GetFallbackVideoSourceQueryHandler(StreamRelaySettings relay, CloudinarySettings cloudinary,
    IStreamEntitlementReader reader) : IRequestHandler<GetFallbackVideoSourceQuery, FallbackVideoSource>
{
    public async Task<FallbackVideoSource> Handle(GetFallbackVideoSourceQuery query, CancellationToken ct)
    {
        if (!relay.Enabled || !CryptographicOperations.FixedTimeEquals(
                SHA256.HashData(Encoding.UTF8.GetBytes(query.RelayKey ?? string.Empty)), SHA256.HashData(Encoding.UTF8.GetBytes(relay.Key!))))
            return new(RelayDecision.UnknownCaller);
        if (!cloudinary.Enabled || !FallbackPaths.TryParse(query.Path, out var tourId))
            return new(RelayDecision.Deny);
        var publicId = FallbackVideoAssets.PublicIdOf(cloudinary.CloudName!, await reader.RunningTourFallbackVideoAsync(tourId, ct));
        return publicId is null
            ? new(RelayDecision.Deny)
            : new(RelayDecision.Allow, FallbackVideoAssets.SignedSourceUrl(cloudinary, publicId));
    }
}
