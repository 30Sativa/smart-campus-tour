using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>Persistence operations for map versions and their manual deployment checks.</summary>
public interface IMapVersionRepository
{
    /// <summary>
    /// Areas whose name a new area cannot take (ADR-0066 item 6): every area except one retired as a whole, i.e. with
    /// versions that are all retired. An area with no version yet still holds its name.
    /// </summary>
    Task<IReadOnlyList<MapArea>> ListAreasHoldingNamesAsync(CancellationToken cancellationToken);
    Task<IReadOnlyList<MapAreaOption>> ListMapAreaOptionsAsync(CancellationToken cancellationToken);
    Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken);
    /// <summary>Serializes creating new areas, taken after the area key lock, so two cannot claim one name (ADR-0066).</summary>
    Task LockNewAreaNamesAsync(CancellationToken cancellationToken);
    Task<MapArea?> GetAreaAsync(string areaKey, CancellationToken cancellationToken);
    Task<MapVersion?> FindMapUploadRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken);
    Task<int> GetNextMapVersionAsync(string areaKey, CancellationToken cancellationToken);

    /// <summary>The area's highest VersionNumber, retired or not; read under the area lock by the caller.</summary>
    Task<MapVersion?> FindLatestMapVersionAsync(string areaKey, CancellationToken cancellationToken);
    Task<MapVersion?> FindMapVersionByNumberAsync(string areaKey, int versionNumber, CancellationToken cancellationToken);
    Task<int?> FindVersionNumberByPackageAsync(string areaKey, byte[] packageSha256, CancellationToken cancellationToken);
    Task<ActiveMapPackageMatch?> FindActiveVersionByPackageAsync(byte[] packageSha256, Guid? excludeMapVersionId, CancellationToken cancellationToken);
    Task<MapVersion?> FindMapVersionAsync(Guid id, bool includePackage, CancellationToken cancellationToken);
    Task<IReadOnlyList<MapVersion>> ListMapVersionsAsync(string? areaKey, int take, bool includeRetired, CancellationToken cancellationToken);
    Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksForPhysicalRobotsAsync(CancellationToken cancellationToken);
    /// <summary>Active physical robots holding a map, with that map and its area (ADR-0066 running robot).</summary>
    Task<IReadOnlyList<Robot>> ListAssignedPhysicalRobotsAsync(CancellationToken cancellationToken);
    /// <summary>
    /// A fresh untracked read of the robot with its assigned map and area. Callers take
    /// <see cref="LockRobotDeploymentStateAsync"/> first: assignment, deactivation and key changes hold that lock.
    /// </summary>
    Task<Robot?> ReadRobotForReadinessAsync(Guid robotId, CancellationToken cancellationToken);
    Task<RobotMapLoad?> ReadRobotMapLoadAsync(Guid robotId, CancellationToken cancellationToken);
    Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken cancellationToken);
    Task<MapDeploymentCheck?> FindDeploymentRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken);
    Task<Robot?> FindPhysicalRobotAsync(string robotCode, CancellationToken cancellationToken);
    Task LockRobotDeploymentStateAsync(Guid robotId, CancellationToken cancellationToken);
    Task<bool> LockAndReadConnectionConfirmationAsync(Guid robotId, CancellationToken cancellationToken);
    Task<MapDeploymentCheck?> GetLatestDeploymentCheckForRobotAsync(Guid robotId, CancellationToken cancellationToken);
    Task<MapDeploymentCheck?> GetLatestDeploymentCheckAsync(Guid mapVersionId, Guid? robotId, CancellationToken cancellationToken);
    Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksForMapAsync(Guid mapVersionId, CancellationToken cancellationToken);
    Task LockMapPreparationStateAsync(Guid mapVersionId, CancellationToken cancellationToken);
    /// <summary>Fresh read of RetiredAt; callers take <see cref="LockMapPreparationStateAsync"/> first (ADR-0041).</summary>
    Task<bool> IsMapVersionRetiredAsync(Guid mapVersionId, CancellationToken cancellationToken);
    /// <summary>Row-locks the version (UPDLOCK, HOLDLOCK) and returns its RetiredAt; Found is false when the version does not exist.</summary>
    Task<(bool Found, DateTimeOffset? RetiredAt)> LockMapVersionRowAsync(Guid mapVersionId, CancellationToken cancellationToken);
    Task SetMapVersionRetirementAsync(Guid mapVersionId, DateTimeOffset? retiredAt, Guid? retiredByUserId, string? reason, CancellationToken cancellationToken);
    Task<MapRetirementImpact> GetMapRetirementImpactAsync(Guid mapVersionId, CancellationToken cancellationToken);
    Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksAsync(Guid mapVersionId, CancellationToken cancellationToken);
    void Add(MapArea area);
    void Add(MapVersion mapVersion);
    void Add(MapDeploymentCheck deploymentCheck);
    void AddAuditLog(AuditLog auditLog);

    /// <summary>Flushes tracked changes inside the active transaction without committing it (needed before FK/LoadMap references to a new MapVersion).</summary>
    Task FlushAsync(CancellationToken cancellationToken) => Task.CompletedTask;

    /// <summary>True when <paramref name="mapVersionId"/> has at least one PASS deployment check (LocalizationPassed &amp;&amp; DisplayPassed).</summary>
    Task<bool> HasPassedDeploymentCheckAsync(Guid mapVersionId, CancellationToken cancellationToken) => Task.FromResult(false);

    /// <summary>
    /// Rule A1: if <paramref name="areaKey"/> has an active physical robot assigned to an active, UNCHECKED version
    /// (other than <paramref name="newVersion"/>), switches the robot to <paramref name="newVersion"/>, queues LoadMap,
    /// retires the old version as <c>replaced_by vN</c>, and logs audit — all inside the active transaction.
    /// Returns null if no robot holds an active version or if the held version already has a PASS deployment check.
    /// </summary>
    Task<MapVersionReplacementInfo?> TryReplaceUncheckedAssignedInAreaAsync(
        string areaKey, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken) =>
        Task.FromResult<MapVersionReplacementInfo?>(null);

    /// <summary>
    /// Rule A1 (rescan path with ReassignRobotAfterSave = true): reassigns <paramref name="robotId"/> to
    /// <paramref name="newVersion"/>, queues LoadMap, retires <paramref name="oldMapVersionId"/> if active and unchecked,
    /// and logs audit — all inside the active transaction.
    /// </summary>
    Task<MapVersionReplacementInfo?> ReplaceUncheckedVersionForRobotAsync(
        Guid robotId, Guid oldMapVersionId, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken) =>
        Task.FromResult<MapVersionReplacementInfo?>(null);

    /// <summary>
    /// ADR-0101: the robot that scanned <paramref name="newVersion"/> takes it when it is active, holds no map, is in no Tour
    /// and no other robot holds the area: assignment, dispatch off, Nav off, LoadMap queued (unless another primary command
    /// is open) and audit, inside the active transaction. Returns the robot code, or null when nothing was assigned.
    /// </summary>
    Task<string?> AssignScannedVersionToFreeRobotAsync(
        Guid robotId, MapVersion newVersion, Guid actorUserId, DateTimeOffset now, CancellationToken cancellationToken) =>
        Task.FromResult<string?>(null);
}
