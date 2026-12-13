using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>ADR-0100: the 3D models attached to map versions.</summary>
public interface IMapVersionModelRepository
{
    Task<MapVersionModel?> FindByRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken);

    /// <summary>The active model of each listed version that has one.</summary>
    Task<IReadOnlyDictionary<Guid, MapVersionModel>> ListActiveAsync(IReadOnlyCollection<Guid> mapVersionIds, CancellationToken cancellationToken);

    /// <summary>Stamps the version's active model removed at once (before a replacement is inserted); returns how many rows changed.</summary>
    Task<int> MarkActiveRemovedAsync(Guid mapVersionId, Guid actorUserId, DateTimeOffset removedAt, CancellationToken cancellationToken);

    void Add(MapVersionModel model);

    void AddAuditLog(AuditLog auditLog);
}
