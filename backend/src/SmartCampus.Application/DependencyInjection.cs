using FluentValidation;
using MediatR;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Behaviors;
using SmartCampus.Application.Features.Auth;
using SmartCampus.Application.Features.Invitations;
using SmartCampus.Application.Features.StreamRelay;
using SmartCampus.Application.Features.StudentQuestions;
using SmartCampus.Application.Features.Tours;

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
            config.AddOpenBehavior(typeof(TourChangeNotificationBehavior<,>));
            config.AddOpenBehavior(typeof(ValidationBehavior<,>));
            config.AddOpenBehavior(typeof(AccountTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(PoiMutationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(RouteMutationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(TourMutationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(RegistrationTransactionBehavior<,>));
            config.AddOpenBehavior(typeof(UnitOfWorkBehavior<,>));
        });

        services.AddValidatorsFromAssembly(assembly);

        // Api replaces this with the /hubs/operations broadcaster.
        services.TryAddSingleton<ITourChangeNotifier, NoTourChangeNotifier>();

        // Scoped use-case collaborators
        services.AddScoped<InvitationIssuer>();
        services.AddScoped<TourStartPreflight>();
        services.AddScoped<StreamEntitlement>();

        // Single-instance in-memory rate/lockout guards
        services.AddSingleton<StudentQuestionGate>();
        services.AddSingleton<InvitationCodeGuard>();
        services.AddSingleton<LoginAttemptGate>();

        return services;
    }
}
