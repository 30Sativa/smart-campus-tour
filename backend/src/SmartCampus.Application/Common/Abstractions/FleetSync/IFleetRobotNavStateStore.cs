namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>
/// Persists truthful <c>navActive</c> transitions reported by Fleet Sync onto <c>dbo.Robots</c> without touching <c>RowVersion</c>.
/// </summary>
public interface IFleetRobotNavStateStore
{
    Task<(Guid RobotId, bool Changed)?> TrySyncNavActiveAsync(
        string robotCode,
        bool navActive,
        DateTimeOffset changedAt,
        CancellationToken cancellationToken);
}
