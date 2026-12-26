using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Notifications;

namespace SmartCampus.Application.Common.Behaviors;

/// <summary>
/// Tells <see cref="IPoiQueueNotifier"/> after a <see cref="IPoiQueueCommand"/> succeeded. Registered outermost, with
/// the other notification behaviors, so it runs only after every transaction and UnitOfWork behavior has committed;
/// a failed or refused command tells nothing.
/// </summary>
public sealed class PoiQueueNotificationBehavior<TRequest, TResponse>(IPoiQueueNotifier notifier)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    public async Task<TResponse> Handle(TRequest request, RequestHandlerDelegate<TResponse> next, CancellationToken cancellationToken)
    {
        var response = await next();
        if (request is IPoiQueueCommand) notifier.PoiQueueChanged();
        return response;
    }
}
