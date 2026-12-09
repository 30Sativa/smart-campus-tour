using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Features.Mapping;

namespace SmartCampus.Application.Common.Behaviors;

/// <summary>Outermost, with the other notification behaviors: sends the request's mapping events only after it committed.</summary>
public sealed class MappingNotificationBehavior<TRequest, TResponse>(MappingEventQueue events, IMappingSessionNotifier notifier)
    : IPipelineBehavior<TRequest, TResponse>
    where TRequest : notnull
{
    public async Task<TResponse> Handle(TRequest request, RequestHandlerDelegate<TResponse> next, CancellationToken cancellationToken)
    {
        TResponse response;
        try
        {
            response = await next();
        }
        catch
        {
            events.Clear();
            throw;
        }
        events.Flush(notifier);
        return response;
    }
}
