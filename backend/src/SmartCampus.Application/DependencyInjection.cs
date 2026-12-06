using FluentValidation;
using MediatR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Behaviors;
using SmartCampus.Application.Features.Auth;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.StaffNotifications;
using SmartCampus.Application.Features.StreamRelay;
using SmartCampus.Application.Features.StudentQuestions;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Application.Features.TourTalk;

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

        // Scoped use-case collaborators
        services.AddScoped<TourBallotSignalQueue>();
        services.AddScoped<InvitationIssuer>();
        services.AddScoped<TourStartPreflight>();
        services.AddScoped<StreamEntitlement>();
        services.AddScoped<GuideVoiceEntitlement>();

        // Single-instance in-memory rate/lockout/talk stores
        services.AddSingleton<StudentQuestionGate>();
        services.AddSingleton<TourTalkStore>();
        services.AddSingleton<InvitationCodeGuard>();
        services.AddSingleton<LoginAttemptGate>();

        return services;
    }
}
