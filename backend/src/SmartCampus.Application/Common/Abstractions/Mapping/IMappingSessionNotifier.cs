namespace SmartCampus.Application.Common.Abstractions.Mapping;

/// <summary>Tells the Technical consoles on /hubs/technical; Api implements it (ADR-0092).</summary>
public interface IMappingSessionNotifier
{
    void PreviewUpdated(Guid sessionId, DateTimeOffset capturedAt);
    void SessionUpdated(Guid sessionId, string state);
    void Completed(Guid sessionId, Guid mapVersionId);
}
