using System.Security.Cryptography;
using System.Text;
using MediatR;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>What the relay's authorization endpoint answers.</summary>
public enum RelayDecision
{
    Allow,
    /// <summary>The caller is the relay but the action is not allowed (MediaMTX refuses; the reaper kicks).</summary>
    Deny,
    /// <summary>The caller did not present the relay key; nothing is decided.</summary>
    UnknownCaller,
}
