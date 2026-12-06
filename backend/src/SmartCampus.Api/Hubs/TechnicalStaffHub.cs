using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using SmartCampus.Application.Common.Authentication;

namespace SmartCampus.Api.Hubs;

/// <summary>Re-read hints only for the Technical Staff console. POI data remains behind the Technical HTTP API.</summary>
[Authorize(Roles = ApplicationRoles.TechnicalStaff)]
public sealed class TechnicalStaffHub : Hub
{
    public const string Path = "/hubs/technical";
}
