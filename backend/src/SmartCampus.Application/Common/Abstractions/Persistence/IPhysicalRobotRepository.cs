using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IPhysicalRobotRepository
{
    Task<IReadOnlyList<Robot>> ListPhysicalRobotsAsync(CancellationToken cancellationToken);
    Task<IReadOnlyList<RobotCommand>> ListOpenLoadMapCommandsAsync(CancellationToken cancellationToken);
    Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksAsync(CancellationToken cancellationToken);
    /// <summary>
    /// SCHEDULED or READY Tours that have not begun running, starting in [<paramref name="from"/>, <paramref name="to"/>), with
    /// their route revision, its map and the robot their active reservation holds. Tours without a revision or a reservation are left out.
    /// </summary>
    Task<IReadOnlyList<UpcomingTourTarget>> ListUpcomingTourTargetsAsync(DateTimeOffset from, DateTimeOffset to, CancellationToken cancellationToken);
    /// <summary>Every robot code, of every source type and retired robots too (ADR-0085 never reuses a number).</summary>
    Task<IReadOnlyList<string>> ListRobotCodesAsync(CancellationToken cancellationToken);
    /// <summary>
    /// Saves the new robot and its audit together, now. Returns false, with nothing written, when
    /// <c>UQ_Robots_RobotCode</c> refuses the code because another registration took it first, so the caller can
    /// recompute. Unlike other repositories this commits itself: the retry needs the unique violation.
    /// </summary>
    Task<bool> TryInsertRegisteredRobotAsync(Robot robot, AuditLog auditLog, CancellationToken cancellationToken);
}

/// <summary>What the shared robot rule needs to judge an upcoming Tour: its robot, revision and the revision's map with its area.</summary>
public sealed record UpcomingTourTarget(Guid TourId, string TourName, DateTimeOffset ScheduledStartAt, Guid RobotId,
    RouteRevision Revision, MapVersion Map);
