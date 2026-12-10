using System.Collections.Concurrent;
using SmartCampus.Application.Common.Abstractions.Mapping;

namespace SmartCampus.Infrastructure.Integrations.Mapping;

/// <summary>
/// ADR-0092 decision 9: the newest preview frame per session lives in this process only, like Fleet Sync telemetry. A
/// restart loses it until the robot sends the next frame (at most a second later while it scans).
/// </summary>
public sealed class InMemoryMappingPreviewStore : IMappingPreviewStore
{
    private readonly ConcurrentDictionary<Guid, MappingPreviewFrame> frames = new();

    public bool TryPut(Guid sessionId, MappingPreviewFrame frame, TimeSpan minimumGap)
    {
        while (true)
        {
            if (!frames.TryGetValue(sessionId, out var current))
            {
                if (frames.TryAdd(sessionId, frame)) return true;
                continue;
            }
            if (frame.ReceivedAt - current.ReceivedAt < minimumGap) return false;
            if (frames.TryUpdate(sessionId, frame, current)) return true;
        }
    }

    public MappingPreviewFrame? Get(Guid sessionId) => frames.TryGetValue(sessionId, out var frame) ? frame : null;

    public void Remove(Guid sessionId) => frames.TryRemove(sessionId, out _);
}
