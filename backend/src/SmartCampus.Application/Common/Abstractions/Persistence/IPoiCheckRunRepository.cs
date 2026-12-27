using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IPoiCheckRunRepository
{
    Task<bool> HasActiveMappingSessionAsync(Guid robotId, CancellationToken ct);
    Task<bool> HasOpenPoiCheckRunAsync(Guid robotId, CancellationToken ct);

    Task<PoiCheckRun?> FindByIdAsync(Guid runId, CancellationToken ct);
    Task<PoiCheckRun?> LockByIdAsync(Guid runId, CancellationToken ct);
    Task<PoiCheckRun?> LockByCommandIdAsync(Guid commandId, CancellationToken ct);
    Task<IReadOnlyList<PoiCheckRun>> ListByPoiRevisionAsync(Guid poiRevisionId, CancellationToken ct);
    Task<IReadOnlySet<Guid>> ListOpenPoiCheckRunRobotIdsAsync(CancellationToken ct);

    Task<PoiProposalRevision?> FindPoiRevisionWithDetailsAsync(Guid poiRevisionId, CancellationToken ct);
    void Add(PoiCheckRun run);
    void AddAuditLog(AuditLog auditLog);
    Task FlushAsync(CancellationToken ct);
}
