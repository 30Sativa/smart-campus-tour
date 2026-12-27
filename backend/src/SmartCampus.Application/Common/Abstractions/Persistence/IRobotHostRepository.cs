using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IRobotHostRepository
{
    Task RecordAsync(
        string robotCode,
        NormalizedRobotHostIdentity identity,
        DateTimeOffset seenAt,
        string source,
        Func<Robot, IReadOnlyList<Robot>, RobotHostChangePlan> planChanges,
        CancellationToken cancellationToken);
}
