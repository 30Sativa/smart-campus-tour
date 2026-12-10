using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IPoiCheckRunRepository
{
    Task<Robot?> LockPhysicalRobotAsync(Guid robotId, CancellationToken ct);
    Task<bool> HasActiveMappingSessionAsync(Guid robotId, CancellationToken ct);
    Task<bool> HasOpenPrimaryCommandAsync(Guid robotId, CancellationToken ct);
    Task<bool> HasOpenPoiCheckRunAsync(Guid robotId, CancellationToken ct);

    Task<RobotCommand?> FindOpenNavCommandAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenNavCommandAsync(Guid robotId, CancellationToken ct);

    Task<RobotCommand?> FindOpenPoiCheckGoToAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenPoiCheckGoToAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> FindOpenPoiCheckCancelForRobotAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenPoiCheckCancelForRobotAsync(Guid robotId, CancellationToken ct);
    Task<RobotCommand?> LockOpenPoiCheckCancelAsync(Guid goToCommandId, CancellationToken ct);

    Task<PoiCheckRun?> FindByIdAsync(Guid runId, CancellationToken ct);
    Task<PoiCheckRun?> LockByIdAsync(Guid runId, CancellationToken ct);
    Task<PoiCheckRun?> LockByCommandIdAsync(Guid commandId, CancellationToken ct);
    Task<IReadOnlyList<PoiCheckRun>> ListByPoiRevisionAsync(Guid poiRevisionId, CancellationToken ct);
    Task<IReadOnlySet<Guid>> ListOpenPoiCheckRunRobotIdsAsync(CancellationToken ct);

    Task<PoiProposalRevision?> FindPoiRevisionWithDetailsAsync(Guid poiRevisionId, CancellationToken ct);
    Task<IReadOnlyList<Robot>> ListPhysicalRobotsWithNavStateAsync(CancellationToken ct);

    void Add(RobotCommand command);
    void Add(PoiCheckRun run);
    void AddAuditLog(AuditLog auditLog);
    Task FlushAsync(CancellationToken ct);
}
