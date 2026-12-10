using System.Collections.Concurrent;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Infrastructure.Integrations.FleetSync;

/// <summary>Singleton: the newest command poll per robot; a later time never goes back.</summary>
public sealed class InMemoryRobotCommandPollTracker : IRobotCommandPollTracker
{
    private readonly ConcurrentDictionary<Guid, DateTimeOffset> polls = new();

    public void Record(Guid robotId, DateTimeOffset polledAt) =>
        polls.AddOrUpdate(robotId, polledAt, (_, previous) => polledAt > previous ? polledAt : previous);

    public DateTimeOffset? LastPollAt(Guid robotId) => polls.TryGetValue(robotId, out var at) ? at : null;
}
