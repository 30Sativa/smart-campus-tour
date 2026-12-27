using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// The robot command queue (<c>dbo.RobotCommands</c>), whatever a command is for: the only home of its queries and locks.
/// <c>Lock*</c> reads are tracked under an update lock; <c>Find*</c>, <c>List*</c> and <c>Has*</c> take none, so a decision
/// made from them is made again behind a lock. Callers take the root lock of the command's purpose first (the Tour, the
/// robot deployment lock or the robot row). "Primary" is every kind but Cancel; UX_RobotCommands_OneOpenPrimary allows one
/// open primary command per robot.
/// </summary>
public interface IRobotCommandRepository
{
    Task<RobotCommand?> FindAsync(Guid id, CancellationToken ct);
    Task<RobotCommand?> LockAsync(Guid id, CancellationToken ct);
    void Add(RobotCommand command);

    /// <summary>Every open command of every robot: candidates for the sweeper.</summary>
    Task<IReadOnlyList<RobotCommand>> ListOpenAsync(CancellationToken ct);
    /// <summary>Every robot's open primary command.</summary>
    Task<IReadOnlyList<RobotCommand>> ListOpenPrimaryAsync(CancellationToken ct);
    /// <summary>True while the robot has any open command, a Cancel too; an UNKNOWN GoTo counts (ADR-0042 §4).</summary>
    Task<bool> HasOpenAsync(Guid robotId, CancellationToken ct);
    Task<bool> HasOpenPrimaryAsync(Guid robotId, CancellationToken ct);
    Task<IReadOnlyList<RobotCommand>> LockOpenPrimaryAsync(Guid robotId, CancellationToken ct);

    /// <summary>The robot's open LoadMap (ADR-0090).</summary>
    Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenLoadMapAsync(Guid robotId, CancellationToken ct);
    /// <summary>Records a finished LoadMap on RobotMapLoads without changing Robots.RowVersion (ADR-0090).</summary>
    Task RecordMapLoadSuccessAsync(Guid robotId, Guid? mapVersionId, byte[]? packageSha256, DateTimeOffset now, CancellationToken ct);
    /// <summary>Records a failed LoadMap on RobotMapLoads; the map loaded before stays recorded (ADR-0090).</summary>
    Task RecordMapLoadFailureAsync(Guid robotId, string reasonCode, DateTimeOffset now, CancellationToken ct);

    /// <summary>The robot's open StartNav, StopNav or SetInitialPose (purpose NAV).</summary>
    Task<RobotCommand?> FindOpenNavAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenNavAsync(Guid robotId, CancellationToken ct);

    /// <summary>An open StartMapping or StopMapping exists for the robot (ADR-0092).</summary>
    Task<bool> HasOpenMappingAsync(Guid robotId, CancellationToken ct);
    /// <summary>Every StartMapping/StopMapping of the session, oldest first, with this transaction's changes not saved yet.</summary>
    Task<IReadOnlyList<RobotCommand>> ListForMappingSessionAsync(Guid sessionId, CancellationToken ct);

    /// <summary>The robot's open GoTo of a run outside a Tour: <paramref name="purpose"/> POI_CHECK or ROUTE_TEST.</summary>
    Task<RobotCommand?> FindOpenGoToAsync(Guid robotId, string purpose, CancellationToken ct);
    Task<RobotCommand?> LockOpenGoToAsync(Guid robotId, string purpose, CancellationToken ct);
    /// <summary>The robot's oldest open Cancel of a run outside a Tour.</summary>
    Task<RobotCommand?> FindOpenCancelAsync(Guid robotId, string purpose, CancellationToken ct);
    Task<RobotCommand?> LockOpenCancelAsync(Guid robotId, string purpose, CancellationToken ct);
    /// <summary>The live Cancel of a GoTo, whatever its purpose.</summary>
    Task<RobotCommand?> LockOpenCancelOfAsync(Guid goToId, CancellationToken ct);
    Task<bool> HasOpenCancelOfAsync(Guid goToId, CancellationToken ct);

    /// <summary>The Tour of the robot's open command, so a poll knows which root lock to take first.</summary>
    Task<Guid?> FindOpenTourIdAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenTourGoToAsync(Guid tourId, CancellationToken ct);
    /// <summary>The GoTo of a Tour leg.</summary>
    Task<RobotCommand?> FindLegGoToAsync(Guid legId, CancellationToken ct);
}
