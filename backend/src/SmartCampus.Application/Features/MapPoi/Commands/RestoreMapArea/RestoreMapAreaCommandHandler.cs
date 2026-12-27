using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.RestoreMapArea;

public sealed class RestoreMapAreaCommandHandler(IMapAreaLifecycleRepository areas, IMapVersionRepository maps, TimeProvider timeProvider)
    : IRequestHandler<RestoreMapAreaCommand, MapAreaRestoreResult>
{
    public async Task<MapAreaRestoreResult> Handle(RestoreMapAreaCommand command, CancellationToken cancellationToken)
    {
        var area = await areas.LockAreaAsync(command.AreaKey, cancellationToken)
            ?? throw new NotFoundException("Map area", (object)command.AreaKey);
        var versions = await areas.ListAreaVersionsAsync(command.AreaKey, cancellationToken);
        var retired = versions
            .Where(version => version.RetiredAt is not null)
            .OrderByDescending(version => version.VersionNumber)
            .ToArray();
        if (retired.Length == 0)
            return new(command.AreaKey, area.DisplayName, null, [], [], "Khu vực không có phiên bản nào đang ngừng.");

        // ADR-0066 item 6: an area retired as a whole gave up its name, so a new area may have taken it since.
        // Reopening it would put two areas in use under one name; that area has to be retired first.
        if (retired.Length == versions.Count)
        {
            await maps.LockNewAreaNamesAsync(cancellationToken);
            var key = CreateMapVersionCommandHandler.AreaNameKey(area.DisplayName);
            if ((await maps.ListAreasHoldingNamesAsync(cancellationToken))
                .FirstOrDefault(item => item.AreaKey != area.AreaKey && CreateMapVersionCommandHandler.AreaNameKey(item.DisplayName) == key) is { } holder)
                throw new ConflictException(
                    $"Khu vực {holder.DisplayName} ({holder.AreaKey}) đang dùng tên này. Ngừng sử dụng khu vực đó rồi mới khôi phục {area.DisplayName} ({area.AreaKey}).",
                    CreateMapVersionCommandHandler.AreaNameTakenCode);
        }

        // Prefer the version that was active when the area was retired; fall back to the newest reopenable retired version.
        var candidates = BuildCandidates(retired, area.ActiveVersionIdAtRetire);
        var now = timeProvider.GetUtcNow();
        var restoredVersions = new List<MapVersionView>();
        var skippedVersions = new List<MapAreaRestoreSkippedVersion>();

        foreach (var candidate in candidates)
        {
            await maps.LockMapPreparationStateAsync(candidate.Id, cancellationToken);
            var (found, retiredAt) = await maps.LockMapVersionRowAsync(candidate.Id, cancellationToken);
            if (!found || retiredAt is null) continue;

            var conflict = await MapRetirement.TryApplyReopenAsync(maps, candidate.Id, command.ActorUserId, retiredAt, now, cancellationToken);
            if (conflict is not null)
            {
                skippedVersions.Add(new MapAreaRestoreSkippedVersion(
                    candidate.Id,
                    candidate.VersionNumber,
                    $"trùng gói {conflict.AreaDisplayName} · v{conflict.VersionNumber}",
                    conflict.AreaDisplayName,
                    conflict.VersionNumber));
                continue;
            }

            restoredVersions.Add(await MapRetirementView.LoadAsync(maps, candidate.Id, cancellationToken));
            await areas.SetActiveVersionIdAtRetireAsync(command.AreaKey, null, cancellationToken);
            break;
        }

        var summary = FormatSummary(restoredVersions, skippedVersions);
        if (restoredVersions.Count > 0 || skippedVersions.Count > 0)
        {
            areas.AddAuditLog(new AuditLog
            {
                ActorUserId = command.ActorUserId,
                Action = MapAreaLifecycleCodes.RestoredAudit,
                EntityType = "MapArea",
                EntityId = command.AreaKey,
                ResultCode = restoredVersions.Count > 0 ? "RESTORED" : "SKIPPED",
                DataJson = JsonSerializer.Serialize(new
                {
                    displayName = area.DisplayName,
                    restoredVersions = restoredVersions.Select(item => new { mapVersionId = item.Id, item.VersionNumber }).ToArray(),
                    skippedVersions = skippedVersions.Select(item => new
                    {
                        mapVersionId = item.MapVersionId,
                        item.VersionNumber,
                        item.Reason,
                        item.ConflictAreaName,
                        item.ConflictVersionNumber
                    }).ToArray(),
                    summary
                }),
                OccurredAt = now
            });
        }

        return new(command.AreaKey, area.DisplayName, restoredVersions.FirstOrDefault(), restoredVersions, skippedVersions, summary);
    }

    private static IReadOnlyList<MapAreaVersionState> BuildCandidates(
        IReadOnlyList<MapAreaVersionState> retiredDescending, Guid? preferredId)
    {
        if (preferredId is not { } targetId) return retiredDescending;
        var preferred = retiredDescending.FirstOrDefault(version => version.Id == targetId);
        if (preferred is null) return retiredDescending;
        return [preferred, .. retiredDescending.Where(version => version.Id != targetId)];
    }

    private static string FormatSummary(
        IReadOnlyList<MapVersionView> restored, IReadOnlyList<MapAreaRestoreSkippedVersion> skipped)
    {
        var openedText = restored.Count > 0
            ? string.Join(", ", restored.Select(item => $"v{item.VersionNumber}"))
            : null;
        var skippedText = skipped.Count > 0
            ? string.Join(", ", skipped.Select(item => $"v{item.VersionNumber} ({item.Reason})"))
            : null;

        if (openedText is not null && skippedText is not null)
            return $"đã mở: {openedText}; bỏ qua: {skippedText}";
        if (openedText is not null)
            return $"đã mở: {openedText}";
        if (skippedText is not null)
            return $"đã mở: không có; bỏ qua: {skippedText}";
        return "Khu vực không có phiên bản nào đang ngừng.";
    }
}
