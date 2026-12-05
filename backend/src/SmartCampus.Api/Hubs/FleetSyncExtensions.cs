using Microsoft.AspNetCore.Authentication;
using SmartCampus.Api.Common.Authentication;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Authentication;

namespace SmartCampus.Api.Hubs;

public static class FleetSyncExtensions
{
    public const string FleetSyncHubPath = "/hubs/operations";

    public static IServiceCollection AddFleetSync(this IServiceCollection services)
    {
        services.AddSingleton<FleetOperationsBroadcaster>();
        // Replaces the Infrastructure default, which has no hub to count.
        services.AddSingleton<HubOperatorConsolePresence>();
        services.AddSingleton<IOperatorConsolePresence>(provider => provider.GetRequiredService<HubOperatorConsolePresence>());
        services.AddHostedService<FleetFreshnessMonitor>();
        // Replaces the Application default: Tour commands tell the consoles to re-read (TourUpdated).
        services.AddSingleton<TourChangeBroadcaster>();
        services.AddSingleton<ITourChangeNotifier>(provider => provider.GetRequiredService<TourChangeBroadcaster>());
        services.AddHostedService(provider => provider.GetRequiredService<TourChangeBroadcaster>());
        services.AddAuthorization(options => options.AddPolicy(
            FleetOperationsAuthorization.StaffPolicy,
            policy => policy.RequireRole(ApplicationRoles.Staff)));
        services.AddAuthentication()
            .AddScheme<AuthenticationSchemeOptions, FleetRobotAuthenticationHandler>(
                FleetRobotAuthentication.Scheme, _ => { });
        return services;
    }

    public static void MapFleetOperations(this WebApplication app) =>
        app.MapHub<FleetOperationsHub>(FleetSyncHubPath, options =>
            options.CloseOnAuthenticationExpiration = true)
            .RequireAuthorization(FleetOperationsAuthorization.StaffPolicy);
}
