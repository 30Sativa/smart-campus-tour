using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Notifications;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Behaviors;
using SmartCampus.Application.Features.Auth;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.StreamRelay;
using SmartCampus.Application.Features.StudentQuestions;
using SmartCampus.Application.Features.Tours.Execution;

namespace SmartCampus.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        var assembly = typeof(DependencyInjection).Assembly;

        services.AddMediatR(config =>
        {
            config.RegisterServicesFromAssembly(assembly);

            // Outermost: notifies consoles only after every transaction below has committed.
            config.AddOpenBehavior(typeof(TourBallotNotificationBehavior<,>));
            config.AddOpenBehavior(typeof(TourChangeNotificationBehavior<,>));
            config.AddOpenBehavior(typeof(StaffNoticeNotificationBehavior<,>));
            config.AddOpenBehavior(typeof(PoiQueueNotificationBehavior<,>));
            config.AddOpenBehavior(typeof(RouteQueueNotificationBehavior<,>));
            config.AddOpenBehavior(typeof(MappingNotificationBehavior<,>));
            config.AddOpenBehavior(typeof(ValidationBehavior<,>));
            config.AddOpenBehavior(typeof(AccountTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(PoiMutationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(RouteMutationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(TourMutationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(RegistrationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(UnitOfWorkBehavior<,>));
        });

        services.AddValidatorsFromAssembly(assembly);

        // Api replaces these defaults with its /hubs/operations and /hubs/technical broadcasters.
        services.TryAddSingleton<ITourChangeNotifier, NoTourChangeNotifier>();
        services.TryAddSingleton<ITourBallotNotifier, NoTourBallotNotifier>();
        services.TryAddSingleton<IStaffNoticeNotifier, NoStaffNoticeNotifier>();
        // A POI change tells the Technical consoles to re-read their POI lists (PoiQueueUpdated); Api replaces the default.
        services.TryAddSingleton<IPoiQueueNotifier, NoPoiQueueNotifier>();
        // A route save, submission, stop/reopen or test run does the same for the route lists (RouteQueueUpdated).
        services.TryAddSingleton<IRouteQueueNotifier, NoRouteQueueNotifier>();
        // ADR-0092: mapping preview/session events on /hubs/technical; Api replaces the default.
        services.TryAddSingleton<IMappingSessionNotifier, NoMappingSessionNotifier>();
        services.AddScoped<MappingEventQueue>();
        services.AddScoped<MappingSessionLifecycle>();
        // ADR-0098: route test runs by the robot and the cumulative leg evidence; the Fleet command handlers ask them.
        services.AddScoped<RouteRobotTestProgress>();
        services.AddScoped<RobotRunSources>();
        services.AddScoped<RobotLegEvidenceRecorder>();

        // Scoped use-case collaborators
        services.AddScoped<IFleetRobotHostTracker, FleetRobotHostTracker>();
        services.AddScoped<TourBallotSignalQueue>();
        services.AddScoped<InvitationIssuer>();
        services.AddScoped<TourStartPreflight>();
        services.AddScoped<StreamEntitlement>();
        services.AddScoped<GuideVoiceEntitlement>();

        // Single-instance in-memory rate/lockout guards
        services.AddSingleton<StudentQuestionGate>();
        services.AddSingleton<InvitationCodeGuard>();
        services.AddSingleton<LoginAttemptGate>();

        return services;
    }
}
