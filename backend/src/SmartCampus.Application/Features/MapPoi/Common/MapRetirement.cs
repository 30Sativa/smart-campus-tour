using System.Text;
using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>Retirement state of a map version (ADR-0041). Retiring stops new work on it; nothing is deleted.</summary>
public static class MapRetirement
{
    public const string Active = "ACTIVE";
    public const string Retired = "RETIRED";
    public const string RetiredCode = "MAP_VERSION_RETIRED";
    public const string RetiredMessage = "Phiên bản bản đồ đã ngừng sử dụng nên không dùng được cho mục mới. Kỹ thuật có thể mở lại.";

    public static string StatusOf(MapVersion map) => map.IsRetired ? Retired : Active;

    /// <summary>
    /// MapVersions has no SQL rowversion, so the retirement state is the version a client echoes back. Only these three
    /// columns can change on a stored map version, and RetiredAt alone decides between them.
    /// </summary>
    public static string RowVersionOf(DateTimeOffset? retiredAt) =>
        Convert.ToBase64String(Encoding.ASCII.GetBytes(retiredAt is null ? "active" : $"retired:{retiredAt.Value.UtcTicks}"));

    /// <summary>
    /// The guard every writer of new work calls after <see cref="IMapVersionRepository.LockMapPreparationStateAsync"/>:
    /// the read happens under the same lock retire and reopen take, so it cannot see a stale state.
    /// </summary>
    public static async Task EnsureActiveAsync(IMapVersionRepository repository, Guid mapVersionId, CancellationToken cancellationToken)
    {
        if (await repository.IsMapVersionRetiredAsync(mapVersionId, cancellationToken))
            throw new ConflictException(RetiredMessage, RetiredCode);
    }

    /// <summary>
    /// Stamps one version retired and appends its MAP_VERSION_RETIRED audit row. Shared by the single-version retire and
    /// the area retire; the caller holds the map-preparation lock and the row lock, and has checked what blocks it.
    /// </summary>
    public static async Task ApplyRetireAsync(IMapVersionRepository repository, Guid mapVersionId, Guid actorUserId, string reason,
        DateTimeOffset now, object auditData, CancellationToken cancellationToken)
    {
        await repository.SetMapVersionRetirementAsync(mapVersionId, now, actorUserId, reason, cancellationToken);
        repository.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId,
            Action = MapRetirementCodes.RetiredAudit,
            EntityType = "MapVersion",
            EntityId = mapVersionId.ToString("D"),
            ResultCode = "RETIRED",
            DataJson = JsonSerializer.Serialize(auditData),
            OccurredAt = now
        });
    }

    /// <summary>
    /// Lifts the stop on one retired version and appends its MAP_VERSION_REOPENED audit row, returning the colliding active
    /// version instead of throwing when the same package is in use elsewhere. Shared by single-version reopen and area restore.
    /// </summary>
    public static async Task<ActiveMapPackageMatch?> TryApplyReopenAsync(IMapVersionRepository repository, Guid mapVersionId,
        Guid actorUserId, DateTimeOffset? retiredAt, DateTimeOffset now, CancellationToken cancellationToken)
    {
        var map = await repository.FindMapVersionAsync(mapVersionId, includePackage: false, cancellationToken)
            ?? throw new NotFoundException("Map version", mapVersionId);
        if (await repository.FindActiveVersionByPackageAsync(map.PackageSha256, mapVersionId, cancellationToken) is { } active)
            return active;

        await repository.SetMapVersionRetirementAsync(mapVersionId, null, null, null, cancellationToken);
        repository.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId,
            Action = MapRetirementCodes.ReopenedAudit,
            EntityType = "MapVersion",
            EntityId = mapVersionId.ToString("D"),
            ResultCode = "REOPENED",
            DataJson = JsonSerializer.Serialize(new { retiredAt }),
            OccurredAt = now
        });
        return null;
    }

    /// <summary>
    /// Lifts the stop on one retired version and appends its MAP_VERSION_REOPENED audit row, refusing when the same package
    /// is in use elsewhere. Shared by the single-version reopen and the area restore; the caller holds both locks.
    /// </summary>
    public static async Task ApplyReopenAsync(IMapVersionRepository repository, Guid mapVersionId, Guid actorUserId,
        DateTimeOffset? retiredAt, DateTimeOffset now, CancellationToken cancellationToken)
    {
        if (await TryApplyReopenAsync(repository, mapVersionId, actorUserId, retiredAt, now, cancellationToken) is { } active)
            throw new ConflictException(
                $"Không thể mở lại vì gói này đang được dùng ở {active.AreaDisplayName} · v{active.VersionNumber}. Ngừng sử dụng phiên bản đó trước.",
                "MAP_PACKAGE_DUPLICATE");
    }
}
