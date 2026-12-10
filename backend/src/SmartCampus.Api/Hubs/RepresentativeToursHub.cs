using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Common.Authentication;

namespace SmartCampus.Api.Hubs;

/// <summary>Re-read hints only. Tour data remains behind the Representative HTTP API.</summary>
[Authorize(Roles = ApplicationRoles.Representative)]
public sealed class RepresentativeToursHub : Hub
{
    public const string Path = "/hubs/representative-tours";
}
