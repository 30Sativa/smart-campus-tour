using System.Security.Cryptography;
using System.Text;
using MediatR;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// One MediaMTX <c>authMethod: http</c> request (ADR-0055), or the reaper's recheck of an open session
/// (<see cref="Recheck"/>). In memory and read-only: not an ICommand.
/// </summary>
public sealed record AuthorizeRelayRequest(string? RelayKey, string? Action, string? Path, string? User, string? Password,
    string? Token, string? Query, bool Recheck = false) : IRequest<RelayDecision>;
