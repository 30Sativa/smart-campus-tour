using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfMapVersionModelRepository(ApplicationDbContext dbContext) : IMapVersionModelRepository
{
    public Task<MapVersionModel?> FindByRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.MapVersionModels.AsNoTracking()
            .SingleOrDefaultAsync(model => model.UploadedByUserId == actorUserId && model.UploadRequestId == requestId, cancellationToken);

    public async Task<IReadOnlyDictionary<Guid, MapVersionModel>> ListActiveAsync(IReadOnlyCollection<Guid> mapVersionIds,
        CancellationToken cancellationToken)
    {
        if (mapVersionIds.Count == 0)
            return new Dictionary<Guid, MapVersionModel>();
        var ids = mapVersionIds.Distinct().ToArray();
        return await dbContext.MapVersionModels.AsNoTracking()
            .Where(model => model.RemovedAt == null && ids.Contains(model.MapVersionId))
            .ToDictionaryAsync(model => model.MapVersionId, cancellationToken);
    }

    // Runs now rather than at SaveChanges, so UX_MapVersionModels_ActiveVersion is free before the replacement is inserted.
    // The runtime may update only these two columns of a saved model.
    public Task<int> MarkActiveRemovedAsync(Guid mapVersionId, Guid actorUserId, DateTimeOffset removedAt, CancellationToken cancellationToken) =>
        dbContext.MapVersionModels.Where(model => model.MapVersionId == mapVersionId && model.RemovedAt == null)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(model => model.RemovedAt, removedAt)
                .SetProperty(model => model.RemovedByUserId, actorUserId), cancellationToken);

    public void Add(MapVersionModel model) => dbContext.MapVersionModels.Add(model);

    public void AddAuditLog(AuditLog auditLog) => dbContext.AuditLogs.Add(auditLog);
}
