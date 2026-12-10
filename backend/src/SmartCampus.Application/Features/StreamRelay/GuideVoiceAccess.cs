using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.TourTalk;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// What a browser needs for the guide voice: connect to <see cref="Url"/> (WHIP for the Operator, WHEP for a Viewer)
/// with <c>?token={Token}</c> before <see cref="ExpiresAt"/>.
/// </summary>
public sealed record GuideVoiceAccess(string Url, string Token, DateTimeOffset ExpiresAt);
