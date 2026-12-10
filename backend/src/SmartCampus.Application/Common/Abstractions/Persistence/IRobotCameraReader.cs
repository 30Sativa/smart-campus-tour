namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IRobotCameraReader
{
    /// <summary>Null when no active (not deactivated) robot has this code.</summary>
    Task<RobotCameraFacts?> GetAsync(string robotCode, CancellationToken cancellationToken);
}
