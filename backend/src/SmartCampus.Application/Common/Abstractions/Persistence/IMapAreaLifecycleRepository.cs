using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Area-level "Ngừng sử dụng khu vực" and "Xóa khu vực". Retiring and reopening a single version stays on
/// <see cref="IMapVersionRepository"/>; this boundary only reads the area's versions, what blocks it, and deletes it.
/// </summary>
public interface IMapAreaLifecycleRepository
{
    /// <summary>The same area lock uploads, scans and POI writers take, then an update lock on the area row.</summary>
    Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken);

    /// <summary>Every version of the area (retired or not), lowest id first, without package bytes.</summary>
    Task<IReadOnlyList<MapAreaVersionState>> ListAreaVersionsAsync(string areaKey, CancellationToken cancellationToken);

    /// <summary>Active robots assigned to a version of the area and SCHEDULED/READY/RUNNING Tours on one.</summary>
    Task<MapAreaRetireBlockers> GetRetireBlockersAsync(string areaKey, CancellationToken cancellationToken);

    /// <summary>Real counts of every row that still refers to each area or one of its versions.</summary>
    Task<IReadOnlyDictionary<string, MapAreaReferenceCounts>> CountReferencesAsync(
        IReadOnlyCollection<string> areaKeys, CancellationToken cancellationToken);

    /// <summary>
    /// Deletes the area's finished scan sessions with their StartMapping/StopMapping commands, every version of the area
    /// (package bytes included) and the area row. The caller has counted nothing else refers to it.
    /// </summary>
    Task<MapAreaDeletion> DeleteAreaAsync(string areaKey, CancellationToken cancellationToken);

    /// <summary>Updates the version that was active when the whole area was retired (or clears it after restore).</summary>
    Task SetActiveVersionIdAtRetireAsync(string areaKey, Guid? activeVersionId, CancellationToken cancellationToken);

    void AddAuditLog(AuditLog auditLog);
}
