using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfFleetRobotConnectionConfirmationStore(ApplicationDbContext dbContext)
    : IFleetRobotConnectionConfirmationStore, IFleetRobotPollConfirmationStore
{
    /// <summary>ADR-0092: an authenticated command poll with the current key confirms the connection, map or no map.</summary>
    public async Task<bool> TryRecordConnectionAsync(string robotCode, byte[] verifiedCredentialHash, DateTimeOffset confirmedAt,
        CancellationToken cancellationToken) =>
        await dbContext.Robots
            .Where(robot => robot.RobotCode == robotCode && robot.SourceType == "PHYSICAL" &&
                robot.CredentialHash != null && robot.CredentialHash == verifiedCredentialHash &&
                robot.FirstAcceptedSyncAt == null)
            .ExecuteUpdateAsync(update => update.SetProperty(robot => robot.FirstAcceptedSyncAt, confirmedAt), cancellationToken) == 1;

    public async Task<bool> TryRecordFirstAcceptedAsync(
        string robotCode,
        byte[] verifiedCredentialHash,
        string mapKey,
        string frameId,
        DateTimeOffset acceptedAt,
        CancellationToken cancellationToken)
    {
        var updated = await dbContext.Robots
            .Where(robot => robot.RobotCode == robotCode && robot.SourceType == "PHYSICAL" &&
                robot.CredentialHash != null &&
                robot.CredentialHash == verifiedCredentialHash &&
                robot.FirstAcceptedMapKey == null && robot.FirstAcceptedFrameId == null)
            // A poll may have confirmed the connection first (ADR-0092); that time stays, the first map is added.
            .ExecuteUpdateAsync(update => update
                .SetProperty(robot => robot.FirstAcceptedSyncAt, robot => robot.FirstAcceptedSyncAt ?? acceptedAt)
                .SetProperty(robot => robot.FirstAcceptedMapKey, mapKey)
                .SetProperty(robot => robot.FirstAcceptedFrameId, frameId), cancellationToken);

        return updated == 1;
    }
}
