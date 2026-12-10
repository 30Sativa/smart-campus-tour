using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>What a valid token says. <see cref="ExpiresAt"/> is checked by the caller, not by <see cref="StreamTokens.Read"/>.</summary>
public sealed record StreamTokenClaims(string Kind, Guid Subject, string RobotCode, DateTimeOffset ExpiresAt);
