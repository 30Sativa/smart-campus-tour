namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>ADR-0091: the one SQL fact the Viewer position read needs, kept to a single small query.</summary>
public interface IStudentRobotPositionReader
{
    /// <summary>The code of the robot assigned to the Tour while it is RUNNING; null in any other state or without one.</summary>
    Task<string?> FindRunningTourRobotCodeAsync(Guid tourId, CancellationToken ct);
}
