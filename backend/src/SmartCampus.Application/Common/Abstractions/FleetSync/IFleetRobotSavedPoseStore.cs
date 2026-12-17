namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>ADR-0100 update: keeps <c>Robots.LastSavedPoseJson/LastSavedPoseAt</c> in step with Fleet Sync.</summary>
public interface IFleetRobotSavedPoseStore
{
    /// <summary>
    /// Stores <paramref name="pose"/> when it is on the robot's assigned map version and newer than the stored one.
    /// Returns whether a row changed.
    /// </summary>
    Task<bool> TrySyncAsync(string robotCode, FleetSavedPose pose, CancellationToken cancellationToken);
}
