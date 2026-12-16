using System.Globalization;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RobotRunBlocker(string Code, string Message);

/// <summary>The robot a check run uses, or why none can.</summary>
public sealed record RobotRunChoice(Robot? Robot, RobotRunBlocker? Blocker)
{
    /// <summary>The chosen robot; otherwise the 409 with the blocker's code and message.</summary>
    public Robot Require() => Robot ?? throw new ConflictException(Blocker?.Message ?? "Không có robot sẵn sàng.",
        Blocker?.Code ?? RobotRunEligibility.NoReadyRobotCode);
}

/// <summary>
/// Where the robot conditions are read. Reservations, route test runs and telemetry are optional, so a caller built without them (old
/// tests) still applies the other conditions.
/// </summary>
public sealed record RobotRunSources(IPoiCheckRunRepository Robots, ITourManagementRepository? Tours = null,
    IRouteRobotTestRepository? RouteTests = null, IFleetTelemetryStore? Telemetry = null);

/// <summary>
/// The robot conditions every run of the real robot outside a Tour shares: the POI check (ADR-0095) and the route test run
/// (ADR-0098). One place, so both answer with the same 409 codes and Vietnamese messages:
/// <list type="bullet">
/// <item><see cref="NoReadyRobotCode"/>: no active robot is ready on the map (the caller's map rule).</item>
/// <item><see cref="NavOffCode"/>: such a robot exists but Nav2 is off.</item>
/// <item><see cref="HeldForTourCode"/>: the robot is in a Tour, held after one (NeedsInspection), or reserved for a Tour whose
/// hold overlaps the run.</item>
/// <item><see cref="BusyCode"/>: it is scanning a map, has an open command, or runs a POI check or a route test.</item>
/// <item><see cref="NotLocalizedCode"/>: Nav2 is on but the robot's latest report has no position on the map yet, so a GoTo
/// could not be delivered. A robot with no report at all is left to the delivery rules.</item>
/// </list>
/// </summary>
public static class RobotRunEligibility
{
    public const string NoReadyRobotCode = "NO_READY_ROBOT";
    public const string NavOffCode = "NAV_OFF";
    public const string HeldForTourCode = "ROBOT_HELD_FOR_TOUR";
    public const string BusyCode = "ROBOT_BUSY";
    public const string NotLocalizedCode = "NOT_LOCALIZED";

    public static string NoReadyRobotMessage(string mapAreaName, int mapVersionNumber) =>
        $"Không có robot nào đã nạp bản đồ {mapAreaName} v{mapVersionNumber}.";

    public static string NavOffMessage(string mapAreaName, int mapVersionNumber) =>
        $"Robot trên bản đồ {mapAreaName} v{mapVersionNumber} chưa bật dẫn đường.";

    public static string BusyMessage(string mapAreaName, int mapVersionNumber) =>
        $"Robot trên bản đồ {mapAreaName} v{mapVersionNumber} đang bận thực hiện lệnh khác.";

    public static string NotLocalizedMessage(string robotCode) =>
        $"Robot {robotCode} chưa có vị trí trên bản đồ. Đặt vị trí ban đầu cho robot rồi chạy lại.";

    /// <param name="readyOnMap">The caller's map rule for one robot (the POI check: assigned and loaded; a route test: also
    /// RobotMapReadiness.EvaluateForRoute). Deactivated robots are left out before it is asked.</param>
    /// <param name="holdWindow">How long the run may take from <paramref name="now"/>; a Tour hold overlapping it holds the robot.</param>
    /// <param name="lockChosen">Start takes the robot's update lock and asks again behind it; a preview reads without locks.</param>
    public static async Task<RobotRunChoice> ChooseAsync(RobotRunSources sources, Func<Robot, bool> readyOnMap,
        string mapAreaName, int mapVersionNumber, DateTimeOffset now, TimeSpan holdWindow, bool lockChosen, CancellationToken ct)
    {
        var candidates = (await sources.Robots.ListPhysicalRobotsWithNavStateAsync(ct))
            .Where(robot => !robot.IsDeactivated && readyOnMap(robot)).ToArray();
        if (candidates.Length == 0)
            return Blocked(NoReadyRobotCode, NoReadyRobotMessage(mapAreaName, mapVersionNumber));

        var navOn = candidates.Where(robot => robot.NavActive).ToArray();
        if (navOn.Length == 0)
            return Blocked(NavOffCode, NavOffMessage(mapAreaName, mapVersionNumber));

        RobotRunBlocker? first = null;
        foreach (var candidate in navOn)
        {
            var robot = candidate;
            if (lockChosen)
            {
                // Read again behind the lock: the map, Nav2 or deactivation may have changed meanwhile.
                var locked = await sources.Robots.LockPhysicalRobotAsync(candidate.Id, ct);
                if (locked is null || locked.IsDeactivated || !readyOnMap(locked) || !locked.NavActive)
                    continue;
                robot = locked;
            }
            var blocker = await BlockerAsync(sources, robot, mapAreaName, mapVersionNumber, now, holdWindow, ct);
            if (blocker is null) return new(robot, null);
            first ??= blocker;
        }
        return new(null, first ?? new RobotRunBlocker(BusyCode, BusyMessage(mapAreaName, mapVersionNumber)));
    }

    private static async Task<RobotRunBlocker?> BlockerAsync(RobotRunSources sources, Robot robot, string mapAreaName,
        int mapVersionNumber, DateTimeOffset now, TimeSpan holdWindow, CancellationToken ct)
    {
        if (robot.CurrentTourId is not null || robot.NeedsInspection)
            return new(HeldForTourCode, $"Robot {robot.RobotCode} đang được giữ cho một Tour.");
        if (sources.Tours is not null &&
            (await sources.Tours.GetActiveReservationsAsync(robot.Id, now, now + holdWindow, ct)).FirstOrDefault() is { } hold)
            return new(HeldForTourCode,
                $"Robot {robot.RobotCode} đang được giữ cho Tour {hold.TourName} ({Time(hold.StartsAt)}–{Time(hold.EndsAt)}).");
        if (await sources.Robots.HasActiveMappingSessionAsync(robot.Id, ct) ||
            await sources.Robots.HasOpenPrimaryCommandAsync(robot.Id, ct) ||
            await sources.Robots.HasOpenPoiCheckRunAsync(robot.Id, ct) ||
            (sources.RouteTests is not null && await sources.RouteTests.HasOpenRunForRobotAsync(robot.Id, ct)))
            return new(BusyCode, BusyMessage(mapAreaName, mapVersionNumber));
        // The same Localized the delivery of a GoTo asks for (PollRobotCommand), so a run is refused now, not expired later.
        var report = sources.Telemetry?.GetLatest()
            .FirstOrDefault(item => string.Equals(item.Robot.RobotCode, robot.RobotCode, StringComparison.Ordinal))?.Report;
        if (report is not null && report.Localized != true)
            return new(NotLocalizedCode, NotLocalizedMessage(robot.RobotCode));
        return null;
    }

    private static RobotRunChoice Blocked(string code, string message) => new(null, new RobotRunBlocker(code, message));

    private static string Time(DateTimeOffset at) =>
        at.ToOffset(TimeSpan.FromHours(7)).ToString("dd/MM HH:mm", CultureInfo.InvariantCulture);
}
