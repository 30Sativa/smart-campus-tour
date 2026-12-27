using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.UnitTests.Support;

/// <summary>When each robot last polled; a robot not in it was never seen.</summary>
internal sealed class PollTrackerStub : IRobotCommandPollTracker
{
    private readonly Dictionary<Guid, DateTimeOffset> polls = [];
    public void Record(Guid robotId, DateTimeOffset polledAt) => polls[robotId] = polledAt;
    public DateTimeOffset? LastPollAt(Guid robotId) => polls.TryGetValue(robotId, out var at) ? at : null;
    public void Clear() => polls.Clear();
}
