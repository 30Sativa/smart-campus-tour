using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class RetireMapAreaCommandHandler(IMapAreaLifecycleRepository areas, IMapVersionRepository maps, TimeProvider timeProvider)
    : IRequestHandler<RetireMapAreaCommand, MapAreaRetirementResult>
{
    public async Task<MapAreaRetirementResult> Handle(RetireMapAreaCommand command, CancellationToken cancellationToken)
    {
        // The area lock stops an upload or a scan adding a version; then, lowest id first, the lock every writer of new work
        // on a version takes (the single-version retire takes the same one), so a robot assignment or a Tour create either
        // commits before the blocker read below or sees the version retired.
        var area = await areas.LockAreaAsync(command.AreaKey, cancellationToken)
            ?? throw new NotFoundException("Map area", (object)command.AreaKey);
        var active = (await areas.ListAreaVersionsAsync(command.AreaKey, cancellationToken))
            .Where(version => version.RetiredAt is null).OrderBy(version => version.Id).ToArray();
        foreach (var version in active)
            await maps.LockMapPreparationStateAsync(version.Id, cancellationToken);

        var blockers = await areas.GetRetireBlockersAsync(command.AreaKey, cancellationToken);
        if (!blockers.IsEmpty)
            throw new ConflictException(InUseMessage(area.DisplayName, blockers), MapAreaLifecycleCodes.InUse,
                blockers: blockers.RobotCodes.Select(code => new ConflictBlocker("ROBOT", code))
                    .Concat(blockers.TourNames.Select(name => new ConflictBlocker("TOUR", name)))
                    .ToArray());

        var now = timeProvider.GetUtcNow();
        var reason = command.Request.Reason?.Trim() is { Length: > 0 } given ? given : MapAreaLifecycleCodes.DefaultRetireReason;
        var retired = new List<(Guid Id, int VersionNumber)>(active.Length);
        foreach (var version in active)
        {
            var (found, retiredAt) = await maps.LockMapVersionRowAsync(version.Id, cancellationToken);
            if (!found || retiredAt is not null) continue;
            await MapRetirement.ApplyRetireAsync(maps, version.Id, command.ActorUserId, reason, now,
                new { reason, areaKey = command.AreaKey, byArea = true }, cancellationToken);
            retired.Add((version.Id, version.VersionNumber));
        }

        // An area with nothing left in use answers the same result again, without a second audit row or overwriting ActiveVersionIdAtRetire.
        if (retired.Count > 0)
        {
            var activeVersionIdAtRetire = retired.MaxBy(item => item.VersionNumber).Id;
            await areas.SetActiveVersionIdAtRetireAsync(command.AreaKey, activeVersionIdAtRetire, cancellationToken);
            areas.AddAuditLog(new AuditLog
            {
                ActorUserId = command.ActorUserId,
                Action = MapAreaLifecycleCodes.RetiredAudit,
                EntityType = "MapArea",
                EntityId = command.AreaKey,
                ResultCode = "RETIRED",
                DataJson = JsonSerializer.Serialize(new
                {
                    displayName = area.DisplayName,
                    reason,
                    activeVersionIdAtRetire,
                    mapVersionIds = retired.Select(item => item.Id).ToArray()
                }),
                OccurredAt = now
            });
        }
        return new(command.AreaKey, area.DisplayName, retired.Count);
    }

    private static string InUseMessage(string displayName, MapAreaRetireBlockers blockers)
    {
        if (blockers.RobotCodes.Count > 0 && blockers.TourNames.Count == 0)
        {
            return $"Chưa ngừng được {displayName}: hiện có robot {string.Join(", ", blockers.RobotCodes)} đang gán phiên bản của khu vực, nên không thể ngừng sử dụng hoặc xóa khu vực. Bỏ gán hoặc đổi bản đồ cho robot trước.";
        }
        if (blockers.RobotCodes.Count == 0 && blockers.TourNames.Count > 0)
        {
            return $"Chưa ngừng được {displayName}: Tour {string.Join(", ", blockers.TourNames)} đã lên lịch, sẵn sàng hoặc đang chạy trên phiên bản của khu vực. Hủy hoặc đổi tuyến các Tour đó trước.";
        }
        return $"Chưa ngừng được {displayName}: hiện có robot {string.Join(", ", blockers.RobotCodes)} đang gán phiên bản của khu vực; Tour {string.Join(", ", blockers.TourNames)} đã lên lịch, sẵn sàng hoặc đang chạy trên phiên bản của khu vực. Bỏ gán robot và hủy hoặc đổi tuyến các Tour đó trước.";
    }
}
