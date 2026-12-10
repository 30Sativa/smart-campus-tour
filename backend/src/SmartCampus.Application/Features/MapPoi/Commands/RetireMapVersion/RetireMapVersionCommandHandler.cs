using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class RetireMapVersionCommandHandler(IMapVersionRepository repository, TimeProvider timeProvider)
    : IRequestHandler<RetireMapVersionCommand, MapVersionView>
{
    public async Task<MapVersionView> Handle(RetireMapVersionCommand command, CancellationToken cancellationToken)
    {
        // The same lock every writer of new work on this version takes, then the row itself: a POI submit, route revision,
        // deployment check, robot assignment or Tour create either commits before this read or sees the retirement.
        await repository.LockMapPreparationStateAsync(command.MapVersionId, cancellationToken);
        var (found, retiredAt) = await repository.LockMapVersionRowAsync(command.MapVersionId, cancellationToken);
        if (!found) throw new NotFoundException("Map version", command.MapVersionId);
        if (!string.Equals(MapRetirement.RowVersionOf(retiredAt), command.Request.ExpectedRowVersion, StringComparison.Ordinal))
            throw new ConflictException("Phiên bản bản đồ vừa được người khác thay đổi. Tải lại rồi thử lại.", MapRetirementCodes.Stale);
        // Unreachable with a matching version, but keeps a retirement from being overwritten.
        if (retiredAt is not null)
            throw new ConflictException("Phiên bản bản đồ đã ngừng sử dụng.", MapRetirement.RetiredCode);

        var impact = await repository.GetMapRetirementImpactAsync(command.MapVersionId, cancellationToken);
        if (impact.AssignedRobots.Count > 0)
            throw new ConflictException(
                $"Phiên bản này đang được gán cho {string.Join(", ", impact.AssignedRobots.Select(robot => robot.RobotCode))}. Đổi hoặc bỏ gán bản đồ của robot trước.",
                MapRetirementCodes.RobotAssigned,
                blockers: impact.AssignedRobots.Select(robot => new ConflictBlocker("ROBOT", robot.RobotCode)).ToArray());
        if (impact.PendingPois.Count + impact.PendingRoutes.Count > 0)
            throw new ConflictException(
                "Còn POI hoặc tuyến đã gửi và đang chờ Kỹ thuật trên phiên bản này. Ghi kết quả cho các mục đó trước.",
                MapRetirementCodes.PendingReviews,
                blockers: impact.PendingPois.Select(poi => new ConflictBlocker("POI", $"{poi.Name} · phiên bản {poi.RevisionNumber}"))
                    .Concat(impact.PendingRoutes.Select(route => new ConflictBlocker("ROUTE", $"{route.Name} · phiên bản {route.RevisionNumber}")))
                    .ToArray());
        if (impact.UpcomingTours.Count > 0)
            throw new ConflictException(
                "Còn Tour đã lên lịch hoặc sẵn sàng dùng tuyến trên phiên bản này. Hủy hoặc đổi tuyến các Tour đó trước.",
                MapRetirementCodes.UpcomingTours,
                blockers: impact.UpcomingTours.Select(tour => new ConflictBlocker("TOUR", tour.Name)).ToArray());

        var now = timeProvider.GetUtcNow();
        var reason = command.Request.Reason.Trim();
        await repository.SetMapVersionRetirementAsync(command.MapVersionId, now, command.ActorUserId, reason, cancellationToken);
        repository.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = MapRetirementCodes.RetiredAudit,
            EntityType = "MapVersion",
            EntityId = command.MapVersionId.ToString("D"),
            ResultCode = "RETIRED",
            DataJson = JsonSerializer.Serialize(new { reason, routes = impact.Routes.Select(route => route.RouteId) }),
            OccurredAt = now
        });
        return await MapRetirementView.LoadAsync(repository, command.MapVersionId, cancellationToken);
    }
}
