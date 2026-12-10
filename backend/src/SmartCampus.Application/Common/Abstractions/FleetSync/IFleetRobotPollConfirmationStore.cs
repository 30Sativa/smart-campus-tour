namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>
/// ADR-0092: Fleet Sync accepts nothing from a robot without a map, so a freshly set-up unassigned robot could never be
/// "connected". Its authenticated command poll with the current key confirms the connection instead (FirstAcceptedSyncAt
/// only; FirstAcceptedMapKey/FrameId wait for the first accepted report).
/// </summary>
public interface IFleetRobotPollConfirmationStore
{
    /// <summary>True when this call recorded it: the key is still current and no confirmation existed.</summary>
    Task<bool> TryRecordConnectionAsync(string robotCode, byte[] verifiedCredentialHash, DateTimeOffset confirmedAt,
        CancellationToken cancellationToken);
}
