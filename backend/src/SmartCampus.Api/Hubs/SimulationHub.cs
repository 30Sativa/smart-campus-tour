using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Common.Abstractions.Simulation;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Api.Hubs;

public sealed class SimulationHub(SimulationBroadcaster broadcaster) : Hub
{
    public override async Task OnConnectedAsync()
    {
        var latest = broadcaster.Latest;
        if (latest is not null)
            await Clients.Caller.SendAsync("PoseUpdated", latest, Context.ConnectionAborted);
        await base.OnConnectedAsync();
    }
}
