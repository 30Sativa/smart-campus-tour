using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.FleetSync;

public sealed class FleetRobotHostTracker(IRobotHostRepository repository) : IFleetRobotHostTracker
{
    public async Task RecordHostSeenAsync(
        string robotCode,
        string? rawHostId,
        string? rawHostname,
        DateTimeOffset seenAt,
        string source,
        CancellationToken cancellationToken)
    {
        var normalized = NormalizedRobotHostIdentity.Normalize(rawHostId, rawHostname);
        if (!normalized.HasAny) return;

        await repository.RecordAsync(
            robotCode,
            normalized,
            seenAt,
            source,
            (robot, others) => RobotHostChangePlanner.Plan(robot, others, normalized, seenAt, source),
            cancellationToken);
    }
}
