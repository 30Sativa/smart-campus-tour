namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public interface IFleetRobotConnectionConfirmationStore
{
    Task<bool> TryRecordFirstAcceptedAsync(
        string robotCode,
        byte[] verifiedCredentialHash,
        string mapKey,
        string frameId,
        DateTimeOffset acceptedAt,
        CancellationToken cancellationToken);
}
