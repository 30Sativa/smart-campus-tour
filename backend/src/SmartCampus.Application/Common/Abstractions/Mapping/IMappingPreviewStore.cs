namespace SmartCampus.Application.Common.Abstractions.Mapping;

/// <summary>The newest preview frame of each mapping session, in memory only (ADR-0092): frames are never stored.</summary>
public interface IMappingPreviewStore
{
    /// <summary>False when the previous accepted frame of the session arrived less than <paramref name="minimumGap"/> ago.</summary>
    bool TryPut(Guid sessionId, MappingPreviewFrame frame, TimeSpan minimumGap);
    MappingPreviewFrame? Get(Guid sessionId);
    void Remove(Guid sessionId);
}

public sealed record MappingPreviewFrame(byte[] Png, int Width, int Height, DateTimeOffset CapturedAt, DateTimeOffset ReceivedAt);
