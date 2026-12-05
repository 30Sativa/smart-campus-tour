using SmartCampus.Api.BackgroundServices;
using SmartCampus.Application.Common.Abstractions.Assistant;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Infrastructure.Integrations.Assistant;
using SmartCampus.Infrastructure.Integrations.Invitations;

namespace SmartCampus.Api.Composition;

internal static class ApiIntegrationsExtensions
{
    public static IServiceCollection AddApiHttpIntegrationsAndWorkers(
        this IServiceCollection services,
        IConfiguration configuration,
        bool includeWorkersAndEmail)
    {
        // Student private Q&A (docs/architecture.md §7.1): opt-in via AiAssistant:BaseUrl, validated at startup.
        services.AddSingleton(new AiAssistantConfiguration(configuration));
        services.AddHttpClient<IAiAssistantClient, HttpAiAssistantClient>(client =>
            client.Timeout = TimeSpan.FromSeconds(20));

        if (!includeWorkersAndEmail)
            return services;

        services.AddHttpClient<IInvitationEmailSender, ResendInvitationEmailSender>(client =>
            client.Timeout = TimeSpan.FromSeconds(20));
        services.AddSingleton<TourCancelNoticeDispatcher>();
        services.AddSingleton<RosterExpiryNoticeDispatcher>();
        if (configuration.GetValue<bool?>("Invitations:EmailWorkerEnabled") != false)
            services.AddHostedService<InvitationEmailWorker>();

        // Recovery first: it must finish before the server, and before the first sweep.
        services.AddHostedService<FleetCommandRestartRecovery>();
        services.AddHostedService<FleetCommandSweeper>();
        services.AddHostedService<TourAutoCancelWorker>();
        services.AddHostedService<TourAutoAdvanceWorker>();
        services.AddHostedService<RosterExpiryWorker>();

        return services;
    }
}
