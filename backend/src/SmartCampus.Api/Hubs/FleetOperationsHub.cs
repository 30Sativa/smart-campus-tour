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

[Authorize(Policy = FleetOperationsAuthorization.StaffPolicy)]
public sealed class FleetOperationsHub(FleetOperationsBroadcaster broadcaster, HubOperatorConsolePresence presence) : Hub
{
    public override async Task OnConnectedAsync()
    {
        presence.Connected(Context.User);
        await Clients.Caller.SendAsync("FleetUpdated", broadcaster.GetCurrentProjection(), Context.ConnectionAborted);
        await base.OnConnectedAsync();
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        presence.Disconnected(Context.User);
        await base.OnDisconnectedAsync(exception);
    }
}
