using SmartCampus.Api.BackgroundServices;
using SmartCampus.Application.Common.Abstractions.Assistant;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Infrastructure.Integrations.Assistant;
using SmartCampus.Infrastructure.Integrations.Invitations;
using SmartCampus.Infrastructure.Integrations.Speech;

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

        // ADR-0081 narration audio: opt-in via AzureSpeech:Region and AzureSpeech:Key, validated at startup.
        var azureSpeech = new AzureSpeechConfiguration(configuration);
        services.AddSingleton<INarrationSpeech>(provider =>
            new AzureNarrationSpeech(
                new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5) }),
                azureSpeech,
                provider.GetRequiredService<ILogger<AzureNarrationSpeech>>()));

        if (!includeWorkersAndEmail)
            return services;

        services.AddHttpClient<IInvitationEmailSender, ResendInvitationEmailSender>(client =>
            client.Timeout = TimeSpan.FromSeconds(20));
        services.AddSingleton<TourCancelNoticeDispatcher>();
        services.AddSingleton<InvitationRevokeNoticeDispatcher>();
        services.AddSingleton<RosterExpiryNoticeDispatcher>();
        if (configuration.GetValue<bool?>("Invitations:EmailWorkerEnabled") != false)
            services.AddHostedService<InvitationEmailWorker>();

        // Recovery first: it must finish before the server, and before the first sweep.
        services.AddHostedService<FleetCommandRestartRecovery>();
        services.AddHostedService<FleetCommandSweeper>();
        services.AddHostedService<TourAutoCancelWorker>();
        services.AddHostedService<TourAutoAdvanceWorker>();
        services.AddHostedService<RosterExpiryWorker>();
        services.AddHostedService<PersonalDataRetentionWorker>();

        return services;
    }
}
