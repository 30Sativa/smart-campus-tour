using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Notifications;

namespace SmartCampus.Application.Common.Behaviors;

/// <summary>
/// Tells <see cref="IRouteQueueNotifier"/> after a <see cref="IRouteQueueCommand"/> succeeded. Registered outermost, with
/// the other notification behaviors, so it runs only after the route transaction and UnitOfWork have committed;
/// a failed or refused command tells nothing.
/// </summary>
public sealed class RouteQueueNotificationBehavior<TRequest, TResponse>(IRouteQueueNotifier notifier)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    public async Task<TResponse> Handle(TRequest request, RequestHandlerDelegate<TResponse> next, CancellationToken cancellationToken)
    {
        var response = await next();
        if (request is IRouteQueueCommand) notifier.RouteQueueChanged();
        return response;
    }
}
