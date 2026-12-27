using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Authentication;
using SmartCampus.Application.Common.Abstractions.FleetCamera;
using SmartCampus.Application.Common.Abstractions.FleetHead;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Monitoring;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using SmartCampus.Application.Common.Abstractions.TourTalk;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Features.FallbackVideo;
using SmartCampus.Application.Features.FleetCamera;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetHead;
using SmartCampus.Application.Features.FleetHead.Models;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.PersonalDataRetention;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.StreamRelay;
using SmartCampus.Application.Features.StudentTour;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Infrastructure.Authentication;
using SmartCampus.Infrastructure.Authentication.Jwt;
using SmartCampus.Infrastructure.Authentication.PasswordHashing;
using SmartCampus.Infrastructure.Authentication.Seeding;
using SmartCampus.Infrastructure.Authentication.UsernameNormalization;
using SmartCampus.Infrastructure.Integrations.FleetCamera;
using SmartCampus.Infrastructure.Integrations.FleetHead;
using SmartCampus.Infrastructure.Integrations.FleetSync;
using SmartCampus.Infrastructure.Integrations.Invitations;
using SmartCampus.Infrastructure.Integrations.Mapping;
using SmartCampus.Infrastructure.Integrations.RobotDiagnostics;
using SmartCampus.Infrastructure.Integrations.TourTalk;
using SmartCampus.Infrastructure.Integrations.Tours;
using SmartCampus.Infrastructure.Monitoring;
using SmartCampus.Infrastructure.Persistence;
using SmartCampus.Infrastructure.Persistence.Internal;
using SmartCampus.Infrastructure.Persistence.Repositories;
using SmartCampus.Infrastructure.Persistence.Seeding;

namespace SmartCampus.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        services.AddSingleton(TimeProvider.System);

        AddPersistence(services, configuration);
        AddAuthentication(services);
        AddDomainSettings(services, configuration);
        AddFleetIntegrations(services, configuration);
        AddInvitationIntegrations(services, configuration);
        AddMonitoring(services);

        return services;
    }

    private static void AddPersistence(IServiceCollection services, IConfiguration configuration)
    {
        var connectionString = configuration.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException(
                "Connection string 'DefaultConnection' is not configured.");

        services.AddDbContext<ApplicationDbContext>(options =>
            options.UseSqlServer(connectionString));

        services.AddScoped<IApplicationDbContext>(provider =>
            provider.GetRequiredService<ApplicationDbContext>());
        services.AddScoped<IDatabaseHealthChecker, EfDatabaseHealthChecker>();
        services.AddSingleton<IDatabaseErrorClassifier, EfSqlExceptionTranslator>();

        // Transactions
        services.AddScoped<IAccountTransaction, EfAccountTransaction>();
        services.AddScoped<IPoiManagementTransaction, EfPoiManagementTransaction>();
        services.AddScoped<IRouteManagementTransaction, EfRouteManagementTransaction>();
        services.AddScoped<ITourManagementTransaction, EfTourManagementTransaction>();
        services.AddScoped<IRegistrationTransaction, EfRegistrationTransaction>();

        // Repositories & read models
        services.AddScoped<IAuthRepository, EfAuthRepository>();
        services.AddScoped<IAccountRepository, EfAccountRepository>();
        services.AddScoped<IAuditLogReader, EfAuditLogReader>();
        services.AddScoped<IStaffNotificationReader, EfStaffNotificationReader>();
        services.AddScoped<IRepresentativeNotificationReader, EfRepresentativeNotificationReader>();

        services.AddScoped<IMapPoiRequestLock, EfMapPoiRequestLock>();
        services.AddScoped<IMapVersionRepository, EfMapVersionRepository>();
        services.AddScoped<IMapVersionModelRepository, EfMapVersionModelRepository>();
        services.AddScoped<IMapAreaLifecycleRepository, EfMapAreaLifecycleRepository>();
        services.AddScoped<IPoiProposalRepository, EfPoiProposalRepository>();
        services.AddScoped<IPoiVerificationRepository, EfPoiVerificationRepository>();
        services.AddScoped<IPoiImportRepository, EfPoiImportRepository>();

        services.AddScoped<IPhysicalRobotRepository, EfPhysicalRobotRepository>();
        services.AddScoped<IPoiCheckRunRepository, EfPoiCheckRunRepository>();
        services.AddScoped<IRouteRobotTestRepository, EfRouteRobotTestRepository>();
        services.AddScoped<IRobotHostRepository, EfRobotHostRepository>();
        services.AddScoped<IRobotBridgeVersionRecorder, EfRobotBridgeVersionRecorder>();
        services.AddScoped<EfFleetRobotConnectionConfirmationStore>();
        services.AddScoped<IFleetRobotConnectionConfirmationStore>(sp => sp.GetRequiredService<EfFleetRobotConnectionConfirmationStore>());
        services.AddScoped<IFleetRobotPollConfirmationStore>(sp => sp.GetRequiredService<EfFleetRobotConnectionConfirmationStore>());
        services.AddScoped<IFleetRobotNavStateStore, EfFleetRobotNavStateStore>();
        services.AddScoped<IFleetRobotSavedPoseStore, EfFleetRobotSavedPoseStore>();
        services.AddScoped<IRobotMapAssignmentManager, EfRobotMapAssignmentManager>();
        services.AddScoped<IPhysicalRobotCredentialManager, EfPhysicalRobotCredentialManager>();
        services.AddScoped<IRobotLifecycleManager, EfRobotLifecycleManager>();
        services.AddScoped<IMappingSessionRepository, EfMappingSessionRepository>();
        services.AddScoped<IRobotCommandRepository, EfRobotCommandRepository>();

        services.AddScoped<IRouteManagementRepository, EfRouteManagementRepository>();
        services.AddScoped<IRouteRevisionRepository, EfRouteRevisionRepository>();
        services.AddScoped<ITourManagementRepository, EfTourManagementRepository>();
        services.AddScoped<IPersonalDataRetentionRepository, EfPersonalDataRetentionRepository>();
        services.AddScoped<IScheduleBlockRepository, EfScheduleBlockRepository>();

        services.AddScoped<IRepresentativeRepository, EfRepresentativeRepository>();
        services.AddScoped<IRegistrationRepository, EfRegistrationRepository>();
        services.AddScoped<IRegistrationReviewRepository, EfRegistrationReviewRepository>();
        services.AddScoped<IRosterEmailChangeRepository, EfRosterEmailChangeRepository>();
        services.AddScoped<IInvitationRepository, EfInvitationRepository>();
        services.AddScoped<IStudentAccessRepository, EfStudentAccessRepository>();
        services.AddScoped<IStudentTourViewReader, EfStudentTourViewReader>();
        services.AddScoped<IStudentRobotPositionReader, EfStudentRobotPositionReader>();
        services.AddScoped<IStudentTourMapReader, EfStudentTourMapReader>();
        services.AddScoped<ITourVoteRepository, EfTourVoteRepository>();

        services.AddScoped<ITourHeadControlReader, EfTourHeadControlReader>();
        services.AddScoped<ITourTalkReader, EfTourTalkReader>();
        services.AddScoped<ITourEngagementReader, EfTourEngagementReader>();
        services.AddScoped<IStudentQuestionEventRecorder, EfStudentQuestionEventRecorder>();
        services.AddScoped<IRobotHeadPoiReader, EfRobotHeadPoiReader>();
        services.AddScoped<IRobotCameraReader, EfRobotCameraReader>();
        services.AddScoped<IQuestTourStopReader, EfQuestTourStopReader>();
        services.AddScoped<IStreamEntitlementReader, EfStreamEntitlementReader>();

        // Explicit CLI seeders
        services.AddScoped<InitialAdminSeeder>();
        services.AddScoped<DemoPoiSeeder>();
    }

    private static void AddAuthentication(IServiceCollection services)
    {
        services.AddSingleton<IPasswordHasher, IdentityPasswordHasher>();
        services.AddSingleton<IUsernameNormalizer, InvariantUsernameNormalizer>();
        services.AddSingleton<IAuthTokenService, JwtAuthTokenService>();
        services.AddSingleton<JwtTokenSettings>();
        services.AddScoped<IFleetRobotAuthenticator, FleetRobotAuthenticator>();
    }

    private static void AddDomainSettings(IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton(_ => new MapPoiSettings(configuration.GetValue<decimal?>("Maps:PoiClearanceMeters")));
        services.AddSingleton(_ => new NarrationTimingSettings(configuration.GetValue<int?>("Narration:LeadInSeconds")));
        services.AddSingleton(_ => new PersonalDataRetentionSettings(
            configuration.GetValue<int?>("Tours:PersonalDataRetentionDays")));
        services.AddSingleton(_ => new RouteRuleSettings(
            configuration.GetValue<int?>("Routes:MinStops"),
            configuration.GetValue<decimal?>("Routes:MinStopSeparationMeters"),
            configuration.GetValue<decimal?>("Routes:NarrationCharsPerSecond")));
        services.AddSingleton(_ => new TourScheduleSettings(
            configuration.GetSection("Tours:Shifts").Get<TourShiftOption[]>(),
            configuration.GetValue<int?>("Tours:RecommendedMaxMinutes"),
            configuration.GetValue<int?>("Tours:MaxCapacity"),
            configuration.GetValue<int?>("Tours:ShortNoticeMinLeadMinutes"),
            configuration.GetValue<double?>("Tours:EstimatedSpeedMetersPerSecond"),
            configuration.GetValue<int?>("Tours:OperatorDisconnectEndEarlyMinutes") ?? 5));
    }

    private static void AddFleetIntegrations(IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<IFleetTelemetryStore, InMemoryFleetTelemetryStore>();
        services.AddSingleton<IRobotDiagnosticsStore, InMemoryRobotDiagnosticsStore>();
        services.AddSingleton<IOperatorConsolePresence, UnavailableOperatorConsolePresence>();

        services.AddSingleton(provider => CreateFleetSyncSettings(
            configuration,
            provider.GetService<ILogger<FleetSyncSettings>>()));

        services.AddSingleton(new FleetCommandSettings(
            configuration.GetValue<bool?>("FleetCommands:Enabled") ?? false,
            configuration.GetValue<int?>("FleetCommands:MaxTelemetryAgeSeconds") ?? 2,
            configuration.GetValue<int?>("FleetCommands:StartLateLimitMinutes") ?? 15,
            configuration.GetValue<int?>("FleetCommands:AcceptWindowSeconds") ?? 30,
            configuration.GetValue<int?>("FleetCommands:LegResultTimeoutSeconds") ?? 600,
            configuration.GetValue<int?>("FleetCommands:SweepIntervalSeconds") ?? 5,
            configuration.GetValue<int?>("FleetCommands:StartEarlyLimitMinutes") ?? 10,
            configuration.GetValue<double?>("FleetCommands:ArrivalToleranceMeters") ?? 0.7,
            configuration.GetValue<double?>("FleetCommands:ArrivalToleranceDegrees") ?? 180.0,
            configuration.GetValue<int?>("FleetCommands:NavCommandTimeoutSeconds") ?? 90,
            configuration.GetValue<int?>("FleetCommands:NavStartTimeout") ?? 240));
        // ADR-0096: the oldest bridge runtime this server needs; unset means nothing is flagged as outdated.
        services.AddSingleton(new BridgeVersionSettings(
            configuration.GetValue<string?>("FleetCommands:MinBridgeCommit"),
            configuration.GetValue<int?>("FleetCommands:MinBridgeBuild")));

        // ADR-0092: robot map scans. The newest preview frame per session stays in memory, like telemetry.
        services.AddSingleton(new MappingSettings(
            configuration.GetValue<int?>("Mapping:AbandonAfterMinutes") ?? 10,
            configuration.GetValue<int?>("Mapping:PreviewMinimumGapMilliseconds") ?? 1000,
            configuration.GetValue<int?>("Mapping:PreviewTouchSeconds") ?? 30,
            configuration.GetValue<int?>("Mapping:OnlineWindowSeconds") ?? 30));
        services.AddSingleton<IMappingPreviewStore, InMemoryMappingPreviewStore>();
        services.AddSingleton<IRobotCommandPollTracker, InMemoryRobotCommandPollTracker>();

        // ADR-0045: Operator head control. In memory per API instance, like the telemetry store.
        services.AddSingleton(new FleetHeadSettings(
            configuration.GetValue<bool?>("FleetHead:Enabled") ?? false,
            configuration.GetValue<int?>("FleetHead:MaxCommandAgeMs") ?? 1000,
            configuration.GetValue<int?>("FleetHead:JogTtlMs") ?? 600,
            configuration.GetValue<int?>("FleetHead:MaxWaitMs") ?? 1500,
            configuration.GetValue<int?>("FleetHead:RobotConnectedWithinMs") ?? 3000,
            (configuration.GetValue<string?>("FleetHead:DefaultMode") ?? HeadModes.Auto).Trim().ToUpperInvariant()));
        services.AddSingleton<IHeadCommandChannel, InMemoryHeadCommandChannel>();
        services.AddSingleton<ITourHeadModeStore, InMemoryTourHeadModeStore>();

        // The Operator's automatic departure switch per Tour, in memory like the head mode: a restart leaves every Tour manual.
        services.AddSingleton<ITourAutoAdvanceStore, InMemoryTourAutoAdvanceStore>();

        // ADR-0052: the Quest camera runs only while a Tour runs or a Staff page holds a lease. In memory, like head control.
        services.AddSingleton(new FleetCameraSettings(
            configuration.GetValue<int?>("FleetCamera:LeaseSeconds") ?? 120,
            configuration.GetValue<int?>("FleetCamera:PollSeconds") ?? 5,
            configuration.GetValue<int?>("FleetCamera:RobotListeningWithinSeconds") ?? 20));
        services.AddSingleton<ICameraDemandStore, InMemoryCameraDemandStore>();
        services.AddSingleton<ITourTalkStore, InMemoryTourTalkStore>();

        // ADR-0055: reading the public relay needs a backend token; unset QuestRelay hands out none.
        services.AddSingleton(new StreamRelaySettings(
            configuration["QuestRelay:WhepUrl"],
            configuration["QuestRelay:RobotCode"],
            configuration["QuestRelay:Key"],
            configuration["QuestRelay:PublishUser"],
            configuration["QuestRelay:PublishPasswordSha256"],
            configuration["QuestRelay:Path"],
            configuration.GetValue<int?>("QuestRelay:TokenSeconds") ?? 120));

        // ADR-0063: Tour fallback videos live on Cloudinary as authenticated assets; unset Cloudinary signs no upload.
        services.AddSingleton(new CloudinarySettings(
            configuration["Cloudinary:CloudName"],
            configuration["Cloudinary:ApiKey"],
            configuration["Cloudinary:ApiSecret"]));
    }

    private static void AddInvitationIntegrations(IServiceCollection services, IConfiguration configuration)
    {
        var invitationConfiguration = new InvitationConfiguration(configuration);
        services.AddSingleton(invitationConfiguration);
        services.AddSingleton(invitationConfiguration.Settings);
        services.AddSingleton(new InvitationCodeGuardSettings(
            configuration.GetValue<int?>("Invitations:CodeGuard:MaxFailures") ?? 5,
            configuration.GetValue<int?>("Invitations:CodeGuard:WindowMinutes") ?? 10,
            configuration.GetValue<int?>("Invitations:CodeGuard:LockMinutes") ?? 15));
        services.AddSingleton<IInvitationCodeService, InvitationCodeService>();
    }

    private static void AddMonitoring(IServiceCollection services)
    {
        services.AddScoped<IInfrastructureMetricsCollector, InfrastructureMetricsCollector>();
    }

    private static FleetSyncSettings CreateFleetSyncSettings(
        IConfiguration configuration,
        ILogger<FleetSyncSettings>? logger)
    {
        if (configuration.GetSection("FleetSync:RobotContexts").Exists())
            logger?.LogWarning("FleetSync:RobotContexts is deprecated and ignored; assign robot map contexts in the Technical Staff web console.");

        static TimeSpan ReadDuration(IConfiguration config, string key, int fallback)
        {
            var value = config.GetValue<int?>($"FleetSync:{key}") ?? fallback;
            if (value < 0 || (value == 0 && key != "MaximumFutureSkewSeconds"))
                throw new InvalidOperationException($"FleetSync:{key} must be positive.");
            return TimeSpan.FromSeconds(value);
        }

        return new FleetSyncSettings(
            ReadDuration(configuration, "MaximumReportAgeSeconds", 30),
            ReadDuration(configuration, "MaximumFutureSkewSeconds", 5),
            ReadDuration(configuration, "SyncFreshnessSeconds", 30),
            ReadDuration(configuration, "PoseFreshnessSeconds", 5),
            ReadDuration(configuration, "FreshnessBroadcastIntervalSeconds", 5),
            ReadDuration(configuration, "OperationsBroadcastTimeoutSeconds", 2),
            ReadDuration(configuration, "OperationsBroadcastRetryDelaySeconds", 1));
    }
}
