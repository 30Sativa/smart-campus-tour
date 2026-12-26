namespace SmartCampus.Application.Common.Abstractions.Mapping;

public sealed class NoMappingSessionNotifier : IMappingSessionNotifier
{
    public void PreviewUpdated(Guid sessionId, DateTimeOffset capturedAt) { }
    public void SessionUpdated(Guid sessionId, string state) { }
    public void Completed(Guid sessionId, Guid mapVersionId) { }
}
