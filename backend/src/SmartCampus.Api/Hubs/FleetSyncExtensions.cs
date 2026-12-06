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
        // Replaces the Application default: a committed vote reaches the consoles at once (BallotUpdated, ADR-0065 addendum).
        services.AddSingleton<TourBallotBroadcaster>();
        services.AddSingleton<SmartCampus.Application.Features.Tours.ITourBallotNotifier>(provider => provider.GetRequiredService<TourBallotBroadcaster>());
        services.AddHostedService(provider => provider.GetRequiredService<TourBallotBroadcaster>());
        // Replaces the Application default: a Technical Staff outcome tells the Staff bells to re-read (StaffNotificationsUpdated).
        services.AddSingleton<StaffNoticeBroadcaster>();
        services.AddSingleton<SmartCampus.Application.Features.StaffNotifications.IStaffNoticeNotifier>(provider => provider.GetRequiredService<StaffNoticeBroadcaster>());
        services.AddHostedService(provider => provider.GetRequiredService<StaffNoticeBroadcaster>());
        // Replaces the Application default: a POI proposal change tells the Technical consoles to re-read (PoiQueueUpdated).
        services.AddSingleton<PoiQueueBroadcaster>();
        services.AddSingleton<SmartCampus.Application.Features.MapPoi.IPoiQueueNotifier>(provider => provider.GetRequiredService<PoiQueueBroadcaster>());
        services.AddHostedService(provider => provider.GetRequiredService<PoiQueueBroadcaster>());
        services.AddAuthorization(options => options.AddPolicy(
            FleetOperationsAuthorization.StaffPolicy,
            policy => policy.RequireRole(ApplicationRoles.Staff)));
        services.AddAuthentication()
            .AddScheme<AuthenticationSchemeOptions, FleetRobotAuthenticationHandler>(
                FleetRobotAuthentication.Scheme, _ => { });
        return services;
    }

    public static void MapFleetOperations(this WebApplication app)
    {
        app.MapHub<FleetOperationsHub>(FleetSyncHubPath, options =>
            options.CloseOnAuthenticationExpiration = true)
            .RequireAuthorization(FleetOperationsAuthorization.StaffPolicy);
        app.MapHub<RepresentativeToursHub>(RepresentativeToursHub.Path, options =>
            options.CloseOnAuthenticationExpiration = true);
        app.MapHub<TechnicalStaffHub>(TechnicalStaffHub.Path, options =>
            options.CloseOnAuthenticationExpiration = true);
    }
}
