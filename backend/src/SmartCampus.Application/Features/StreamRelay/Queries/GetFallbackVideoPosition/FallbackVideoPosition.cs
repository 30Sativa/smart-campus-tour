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
