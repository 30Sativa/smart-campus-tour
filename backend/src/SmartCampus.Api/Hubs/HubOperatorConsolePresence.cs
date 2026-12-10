using System.Collections.Concurrent;
using System.Globalization;
using System.Security.Claims;
using System.Threading.Channels;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Application.Common.Authentication;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Api.Hubs;

/// <summary>
/// An Operator's console is connected while they hold an open /hubs/operations connection (ADR-0042 open decision 4). In memory,
/// so it is per API instance like the telemetry store, and starts empty: after a restart the console must reconnect.
/// </summary>
public sealed class HubOperatorConsolePresence : IOperatorConsolePresence
{
    private readonly ConcurrentDictionary<Guid, int> connections = new();

    public bool? IsConnected(Guid userId) => connections.TryGetValue(userId, out var count) && count > 0;

    public void Connected(ClaimsPrincipal? user)
    {
        if (user.TryGetUserId() is { } id) connections.AddOrUpdate(id, 1, (_, count) => count + 1);
    }

    public void Disconnected(ClaimsPrincipal? user)
    {
        if (user.TryGetUserId() is { } id) connections.AddOrUpdate(id, 0, (_, count) => Math.Max(0, count - 1));
    }
}
