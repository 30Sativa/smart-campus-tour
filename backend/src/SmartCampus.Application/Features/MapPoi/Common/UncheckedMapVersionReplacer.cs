using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>Metadata returned when Rule A1 replaces an unchecked version and reassigns its robot.</summary>
public sealed record MapVersionReplacementInfo(int ReplacedVersionNumber, Guid RobotId, string RobotCode);

/// <summary>
/// Rule A1 (ADR-0099): When a new map version is created for an area (by scan or upload), if the area's assigned
/// version has NOT passed a deployment check, switch the robot to the new version, queue LoadMap, retire the old
/// version as <c>replaced_by vN</c>, and write an audit log in the same transaction. If the assigned version already
/// passed a deployment check, leave the robot and old version untouched so the new version sits alongside.
/// </summary>
public static class UncheckedMapVersionReplacer
{
    public const string AuditAction = "MAP_VERSION_REPLACED_UNCHECKED";
    public const string SupersededReason = "MAP_REPLACED";

    public static string RetireReason(int newVersionNumber) => $"replaced_by v{newVersionNumber}";

    public static string AuditSummary(string robotCode, int oldVersionNumber, int newVersionNumber) =>
        $"{robotCode} chuyển v{oldVersionNumber} → v{newVersionNumber} (v{oldVersionNumber} chưa kiểm)";

    public static async Task<MapVersionReplacementInfo?> ApplyAsync(
        IMapVersionRepository repository,
        MapArea area,
        MapVersion newVersion,
        Guid actorUserId,
        DateTimeOffset now,
        CancellationToken ct,
        Guid? preferredRobotId = null,
        Guid? preferredOldMapVersionId = null)
    {
        if (preferredRobotId is { } robotId && preferredOldMapVersionId is { } oldVersionId)
        {
            await repository.FlushAsync(ct);
            var replaced = await repository.ReplaceUncheckedVersionForRobotAsync(
                robotId, oldVersionId, newVersion, actorUserId, now, ct);
            if (replaced is not null)
                return replaced;
        }

        await repository.FlushAsync(ct);
        return await repository.TryReplaceUncheckedAssignedInAreaAsync(
            area.AreaKey, newVersion, actorUserId, now, ct);
    }
}
