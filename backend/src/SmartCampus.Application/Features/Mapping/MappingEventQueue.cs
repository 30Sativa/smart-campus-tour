using SmartCampus.Application.Common.Abstractions.Mapping;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>
/// Scoped: what one request changed on mapping sessions. <see cref="MappingNotificationBehavior{TRequest,TResponse}"/>
/// sends it after every transaction committed; a failed request sends nothing.
/// </summary>
public sealed class MappingEventQueue
{
    private readonly List<Action<IMappingSessionNotifier>> pending = [];

    public void SessionUpdated(Guid sessionId, string state) => pending.Add(n => n.SessionUpdated(sessionId, state));
    public void Completed(Guid sessionId, Guid mapVersionId) => pending.Add(n => n.Completed(sessionId, mapVersionId));
    public void PreviewUpdated(Guid sessionId, DateTimeOffset capturedAt) => pending.Add(n => n.PreviewUpdated(sessionId, capturedAt));

    public void Flush(IMappingSessionNotifier notifier)
    {
        foreach (var send in pending) send(notifier);
        pending.Clear();
    }

    public void Clear() => pending.Clear();
}
