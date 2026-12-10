using SmartCampus.Application.Common.Abstractions.FleetCamera;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>What a browser needs to watch the relay: connect to <c>{WhepUrl}?token={Token}</c> before <see cref="ExpiresAt"/>.</summary>
public sealed record StreamAccess(string WhepUrl, string Token, DateTimeOffset ExpiresAt);
