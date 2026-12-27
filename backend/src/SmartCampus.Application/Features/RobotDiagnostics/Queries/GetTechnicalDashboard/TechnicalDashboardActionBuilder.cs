using System.Globalization;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetTechnicalDashboard;

internal static class TechnicalDashboardActionBuilder
{
    public static IEnumerable<TechnicalActionItem> BuildUpcomingTourItems(
        IReadOnlyList<Robot> robots,
        IReadOnlyDictionary<Guid, MapDeploymentCheck> deploymentChecks,
        IReadOnlyList<UpcomingTourTarget> upcomingTargets)
    {
        var robotsById = robots.ToDictionary(robot => robot.Id);
        var blocked = new List<(UpcomingTourTarget Tour, Robot Robot, string Reason)>();
        foreach (var tour in upcomingTargets)
        {
            if (!robotsById.TryGetValue(tour.RobotId, out var robot)) continue;
            if (TourTarget.RobotBlockReason(robot, deploymentChecks.GetValueOrDefault(robot.Id), tour.Map, tour.Revision) is { } reason)
                blocked.Add((tour, robot, reason));
        }

        return blocked.GroupBy(item => item.Robot.Id)
            .Select(group => group.OrderBy(item => item.Tour.ScheduledStartAt).ToArray())
            .OrderBy(group => group[0].Tour.ScheduledStartAt)
            .Select(group =>
            {
                var (first, robot, reason) = group[0];
                var firstTour = $"Tour {first.TourName} {LocalTime(first.ScheduledStartAt)}";
                return new TechnicalActionItem(
                    "TOUR_ROBOT_NOT_READY",
                    "WARNING",
                    group.Length == 1
                        ? $"{firstTour} chưa chạy được"
                        : $"{group.Length} Tour sắp tới của robot {robot.RobotCode} chưa chạy được",
                    group.Length == 1 ? reason : $"{reason} Sớm nhất: {firstTour}.",
                    robot.Id.ToString(),
                    $"/technical/robots?robot={robot.Id}");
            });
    }

    public static IEnumerable<TechnicalActionItem> BuildMapsWithoutRobot(
        IReadOnlyList<MapVersion> activeMaps,
        IReadOnlyList<Robot> robots,
        IReadOnlyList<PoiVerificationQueueItem> poiQueue,
        IReadOnlyList<RouteRevisionView> routeQueue)
    {
        var held = robots.Where(robot => !robot.IsDeactivated && robot.AssignedMapVersionId is not null)
            .Select(robot => robot.AssignedMapVersionId!.Value).ToHashSet();
        var waiting = poiQueue.Select(item => item.Revision.MapVersionId).Concat(routeQueue.Select(item => item.MapVersionId))
            .GroupBy(id => id).ToDictionary(group => group.Key, group => group.Count());
        return activeMaps.Where(map => waiting.ContainsKey(map.Id) && !held.Contains(map.Id))
            .OrderBy(map => map.AreaKey, StringComparer.Ordinal).ThenBy(map => map.VersionNumber)
            .Select(map => new TechnicalActionItem(
                "MAP_WITHOUT_ROBOT",
                "INFO",
                $"Bản đồ {RobotMapReadiness.Label(map, map.Id)} chưa có robot",
                $"{RobotMapReadiness.Label(map, map.Id)}: {waiting[map.Id]} POI/tuyến đang chờ nhưng chưa robot nào gán bản đồ này.",
                map.Id.ToString(),
                $"/technical/maps?map={map.Id}"));
    }

    public static IEnumerable<TechnicalActionItem> BuildQueueActions(
        IReadOnlyList<PoiVerificationQueueItem> poiQueue,
        IReadOnlyList<RouteRevisionView> routeQueue,
        IReadOnlyList<RouteRevisionView> routeReruns,
        IReadOnlySet<Guid> waitingForRobotMapIds)
    {
        var poiNow = poiQueue.Count(item => !waitingForRobotMapIds.Contains(item.Revision.MapVersionId));
        var poiWaiting = poiQueue.Count - poiNow;
        var routeNow = routeQueue.Count(item => !waitingForRobotMapIds.Contains(item.MapVersionId));
        var routeWaiting = routeQueue.Count - routeNow;

        if (poiNow > 0)
        {
            yield return new TechnicalActionItem(
                "POI_QUEUE",
                "INFO",
                $"{poiNow} POI đang chờ kiểm chứng kỹ thuật",
                poiWaiting > 0
                    ? $"{poiNow} POI có thể kiểm ngay; {poiWaiting} POI khác đang chờ robot (xem mục bản đồ chưa có robot)."
                    : "Có đề xuất POI mới từ nhân viên vận hành đang chờ đo đạc và kiểm tra.",
                null,
                "/technical/pois");
        }

        if (routeNow > 0)
        {
            yield return new TechnicalActionItem(
                "ROUTE_QUEUE",
                "INFO",
                $"{routeNow} tuyến đang chờ chạy thử",
                routeWaiting > 0
                    ? $"{routeNow} tuyến có thể chạy thử ngay; {routeWaiting} tuyến khác đang chờ robot (xem mục bản đồ chưa có robot)."
                    : "Có bản sửa đổi tuyến đang chờ xác nhận kỹ thuật và chạy thử trên thực tế.",
                null,
                "/technical/route-tests");
        }

        if (routeReruns.Count > 0)
        {
            yield return new TechnicalActionItem(
                "ROUTE_RERUN",
                "WARNING",
                $"{routeReruns.Count} tuyến cần chạy lại",
                "Lần chạy đạt của các tuyến này đo theo cách cũ nên chưa xếp lịch được. Cần ghi một lần chạy mới.",
                null,
                "/technical/route-tests");
        }
    }

    private static string LocalTime(DateTimeOffset at) =>
        at.ToOffset(TimeSpan.FromHours(7)).ToString("dd/MM HH:mm", CultureInfo.InvariantCulture);
}
