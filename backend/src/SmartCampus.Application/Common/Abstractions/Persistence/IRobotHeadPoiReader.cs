namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IRobotHeadPoiReader
{
    /// <summary>Null when no physical robot has this code.</summary>
    Task<RobotHeadPoiSet?> GetAsync(string robotCode, CancellationToken cancellationToken);
}
