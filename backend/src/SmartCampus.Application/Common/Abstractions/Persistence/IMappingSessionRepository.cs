using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Persistence of robot mapping sessions (ADR-0092). Runs inside the Tour command transaction, like the robot command
/// queue it shares. Lock order: start request, area, robot deployment, then rows.
/// </summary>
public interface IMappingSessionRepository
{
    /// <summary>Serializes one Technical Staff start request (actor, requestId); call first.</summary>
    Task LockStartRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct);
    /// <summary>The robot deployment lock assignment, deactivation, key changes and Tour Start take (ADR-0066).</summary>
    Task LockRobotAsync(Guid robotId, CancellationToken ct);
    Task<MappingSession?> FindByRequestAsync(Guid actorUserId, Guid requestId, CancellationToken ct);
    /// <summary>Fresh untracked physical robot with its current credential hash and current Tour.</summary>
    Task<Robot?> ReadPhysicalRobotAsync(Guid robotId, CancellationToken ct);
    Task<Robot?> FindPhysicalRobotByCodeAsync(string robotCode, CancellationToken ct);
    /// <summary>A Tour hold on the robot that is not released and has not ended at <paramref name="now"/>.</summary>
    Task<string?> FindEffectiveReservationTourNameAsync(Guid robotId, DateTimeOffset now, CancellationToken ct);
    /// <summary>Tracked with UPDLOCK.</summary>
    Task<MappingSession?> LockAsync(Guid sessionId, CancellationToken ct);
    /// <summary>The robot's RUNNING/SAVING session, tracked with UPDLOCK; null when the robot is not mapping.</summary>
    Task<MappingSession?> LockActiveForRobotAsync(Guid robotId, CancellationToken ct);
    Task<MappingSession?> FindActiveForRobotAsync(Guid robotId, CancellationToken ct);
    Task<MappingSession?> FindActiveForAreaAsync(string areaKey, CancellationToken ct);
    /// <summary>
    /// The area has at least one version and every version is retired ("Ngừng sử dụng khu vực", ADR-0097); call under the
    /// area lock so a concurrent retire or restore cannot change the answer.
    /// </summary>
    Task<bool> IsAreaRetiredAsync(string areaKey, CancellationToken ct);
    /// <summary>Untracked, with robot, area, starter, result version and both commands, for the view.</summary>
    Task<MappingSession?> ReadAsync(Guid sessionId, CancellationToken ct);
    Task<IReadOnlyList<MappingSession>> ListAsync(bool activeOnly, int take, CancellationToken ct);
    /// <summary>Open non-Cancel commands of the robot, tracked with UPDLOCK (at most one by UX_RobotCommands_OneOpenPrimary).</summary>
    Task<IReadOnlyList<RobotCommand>> LockOpenPrimaryCommandsAsync(Guid robotId, CancellationToken ct);

    /// <summary>Robot list (mappingStart): every robot's open non-Cancel commands, unlocked.</summary>
    Task<IReadOnlyList<RobotCommand>> ListOpenPrimaryCommandsAsync(CancellationToken ct);

    /// <summary>Robot list (mappingStart): per robot, the Tour of its earliest effective reservation at <paramref name="now"/>.</summary>
    Task<IReadOnlyDictionary<Guid, string>> ListEffectiveReservationTourNamesAsync(DateTimeOffset now, CancellationToken ct);
    /// <summary>Untracked probe: an open StartMapping/StopMapping exists for the robot.</summary>
    Task<bool> HasOpenMappingCommandAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> FindCommandAsync(Guid commandId, CancellationToken ct);
    /// <summary>Every StartMapping/StopMapping of the session, untracked, oldest first.</summary>
    Task<IReadOnlyList<RobotCommand>> ListSessionCommandsAsync(Guid sessionId, CancellationToken ct);
    /// <summary>Writes pending changes inside the ambient transaction (a closed command frees the unique index before an insert).</summary>
    Task FlushAsync(CancellationToken ct);
    /// <summary>
    /// Sets LastPreviewAt now, in its own statement, without loading the row; the first call for a session (LastPreviewAt
    /// still NULL) also sets FirstPreviewAt, which is never changed afterwards.
    /// </summary>
    Task TouchPreviewAsync(Guid sessionId, DateTimeOffset at, CancellationToken ct);
    void Add(MappingSession session);
    void Add(RobotCommand command);
    void AddAuditLog(AuditLog auditLog);
}
