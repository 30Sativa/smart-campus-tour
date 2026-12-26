using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Execution;

/// <summary>
/// The Start conditions table of architecture §3.2 (ADR-0042), one check per row, read from real data: DB, the
/// in-memory Fleet Sync store, configuration and console presence. Fail-closed: a value that is missing or has no
/// source fails. Only root causes reach <see cref="TourStartChecks.BlockedBy"/>: a check that needs another check's
/// input runs only when that check passed, otherwise it is listed as not passed with the reason and left out.
/// The start-checks read and the Start request evaluate the same list.
/// </summary>
public sealed class TourStartPreflight(ITourManagementRepository repository, IRobotCommandRepository robotCommands, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, IMapVersionRepository maps, IFleetTelemetryStore telemetry,
    IOperatorConsolePresence consoles, FleetCommandSettings settings, TimeProvider clock)
{
    public const string FailedCode = "START_PRECONDITION_FAILED";
    public const string TransportDisabledCode = "COMMAND_TRANSPORT_DISABLED";
    public const string MovementFailedCode = "MOVE_PRECONDITION_FAILED";
    public const string TransportCheck = "commandTransportEnabled";
    public const string AllViewersJoinedCheck = "allViewersJoined";
    public const string HasAcceptedRowsCheck = "hasAcceptedRows";
    /// <summary>ADR-0100 update (17/12/2026): a machine check, never an Operator tick.</summary>
    public const string RobotHasPoseCheck = "robotHasPoseOnRouteMap";
    public const string RobotNoPoseCode = "ROBOT_NO_POSE";
    public const string RobotNoPoseMessage =
        "Robot chưa có vị trí trên bản đồ. Technical Staff bật dẫn đường và đặt vị trí ban đầu ở trang Robot.";
    /// <summary>How recent the robot's map pose must be for Start.</summary>
    public static readonly TimeSpan PoseMaxAge = TimeSpan.FromSeconds(30);

    /// <summary>
    /// <paramref name="viewer"/> adds <c>callerIsOperator</c> (the read only; Start answers 403 instead).
    /// <paramref name="confirmation"/> adds the four on-site checks (Start only). With <paramref name="lockTarget"/> the
    /// caller holds the Tour root lock, and the map preparation, robot deployment and robot reservation locks are
    /// taken in the order READY and Tour create use, held through the end of the transaction.
    /// <paramref name="holdAtStart"/> evaluates opening the Tour without its first leg: whether the robot is localized and
    /// ready to move is shown, not required, because the Operator checks and fixes it before departing, where the
    /// movement checks and the on-site confirmations apply.
    /// </summary>
    public async Task<TourStartChecks> EvaluateAsync(Tour tour, Guid? viewer, TourStartConfirmation? confirmation,
        bool includeConfirmation, bool lockTarget, CancellationToken ct, bool holdAtStart = false)
    {
        // CK_Tours_VersionedTarget_Complete keeps RouteRevisionId and OperatorUserId null together.
        var revision = tour.RouteRevisionId is { } revisionId && tour.OperatorUserId is not null
            ? await revisions.FindRevisionAsync(revisionId, ct) : null;
        var stale = revision is null ? null : await TourReadiness.Failure(() =>
            TourTarget.RequireSchedulableRevisionAsync(revisions, maps, revision, lockTarget, ct));
        var map = revision is null ? null : await revisions.GetMapAsync(revision.MapVersionId, ct);

        // Reservations of this Tour change only under its root lock, so the robot is known before its locks.
        var reservation = await repository.FindActiveReservationAsync(tour.Id, ct);
        if (reservation is not null && lockTarget)
        {
            await revisions.LockRobotDeploymentStateAsync(reservation.RobotId, ct);
            await repository.LockRobotReservationsAsync(reservation.RobotId, ct);
        }
        var robot = reservation is null ? null : await TourTarget.FindReservedRobotAsync(revisions, reservation.RobotId, ct);
        var robotIssue = robot is null || revision is null ? null : await TourTarget.ReservedRobotIssueAsync(revisions, robot, revision, ct);
        var incident = robot is not null && await repository.HasRobotTourNeedingAssistanceAsync(robot.Id, null, ct);
        var openCommand = robot is not null && await robotCommands.HasOpenAsync(robot.Id, ct);
        var pending = await registrations.HasPendingDecisionsAsync(tour.Id, ct);
        var accepted = !pending && (tour.IsShortNotice || await registrations.HasAcceptedRowsAsync(tour.Id, ct));
        var snapshot = robot is null ? null
            : telemetry.GetLatest().FirstOrDefault(item => string.Equals(item.Robot.RobotCode, robot.RobotCode, StringComparison.Ordinal));
        // Read after every lock, so a wait cannot carry the Tour out of its window unnoticed.
        var now = clock.GetUtcNow();
        var opensAt = StartOpensAt(tour, reservation);

        var list = new Checklist();
        list.Add("tourReady", "DB", tour.State == "READY" && !tour.HasExecutionState,
            tour.State == "READY" && !tour.HasExecutionState ? "Tour đang READY." : $"Tour đang {tour.State}; chỉ Tour READY chưa Start mới Start được.");
        if (viewer is { } caller)
            list.Add("callerIsOperator", "DB", tour.OperatorUserId == caller,
                tour.OperatorUserId == caller ? "Bạn là người vận hành của Tour." : "Chỉ người vận hành được giao cho Tour mới Start được.");
        list.Add("withinStartWindow", "DB", Window(tour.ScheduledStartAt, opensAt, now, out var windowDetail), windowDetail);

        list.Add("reservationActive", "DB", robot is not null,
            robot is not null ? $"Tour đang giữ robot {robot.RobotCode}."
            : reservation is null ? "Tour chưa giữ robot cho khung giờ của mình." : "Không xác định được robot Tour đang giữ.");
        if (revision is null)
            list.Add("revisionStillSchedulable", "DB", false, "Tour không chạy trên một phiên bản tuyến đã thử.");
        else
            list.Add("revisionStillSchedulable", "DB", stale is null,
                stale is null ? "Phiên bản tuyến vẫn có lần chạy thử đạt, POI và bản đồ hợp lệ." : $"{stale.Code}: {stale.Message}");

        if (robot is null)
            list.Skip("reservationActive", "DB", ["robotEligibleForRoute", "robotMapMatchesRoute", "robotNotNeedsInspection",
                "robotNotHeldByOtherTour", "robotDispatchEnabled"]);
        else
        {
            if (revision is null)
                list.Skip("revisionStillSchedulable", "DB", ["robotEligibleForRoute", "robotMapMatchesRoute"]);
            else
            {
                list.Add("robotEligibleForRoute", "DB", robotIssue is null, robotIssue ?? "Robot dùng được cho phiên bản tuyến.");
                // The assignment part of the readiness rule (ADR-0066), kept as its own row for the UI.
                list.Add("robotMapMatchesRoute", "DB", robot.AssignedMapVersionId == revision.MapVersionId,
                    robot.AssignedMapVersionId == revision.MapVersionId ? "Robot được gán đúng bản đồ của tuyến."
                    : RobotMapReadiness.NotAssignedMessage(robot));
            }
            list.Add("robotNotNeedsInspection", "DB", !robot.NeedsInspection,
                robot.NeedsInspection ? "Robot đang chờ kiểm tra tại chỗ." : "Robot không chờ kiểm tra.");
            list.Add("robotNotHeldByOtherTour", "DB", robot.CurrentTourId is null,
                robot.CurrentTourId is null ? "Robot không bị Tour nào giữ." : "Robot đang bị một Tour khác giữ.");
            list.Add("robotDispatchEnabled", "DB", robot.IsDispatchEnabled,
                robot.IsDispatchEnabled ? "Robot được phép điều phối." : "Robot chưa được bật điều phối (IsDispatchEnabled = 0).");
        }

        list.Add("noPendingDecisions", "DB", !pending,
            pending ? "Còn dòng đăng ký hoặc yêu cầu đổi email đang chờ Staff duyệt." : "Không còn quyết định đang chờ.");
        // READY needs an accepted row (NO_ACCEPTED_ROWS); Start rechecks it, since a row can leave a READY Tour.
        if (pending)
            list.Skip("noPendingDecisions", "DB", [HasAcceptedRowsCheck]);
        else
            list.Add(HasAcceptedRowsCheck, "DB", accepted,
                tour.IsShortNotice ? TourReadiness.QuickTourNeedsNoRowMessage
                : accepted ? "Tour có dòng đăng ký đã được duyệt." : TourReadiness.NoAcceptedRowsMessage);

        // ADR-0057 (amends ADR-0050 decision 2): before the published time the waiting room is shown, never blocks.
        if (now >= tour.ScheduledStartAt)
            list.Info(AllViewersJoinedCheck, "DB", "Không áp dụng: đã tới giờ bắt đầu.");
        else if (now >= opensAt)
            list.Info(AllViewersJoinedCheck, "DB", ViewerPresenceDetail(await repository.GetViewerPresenceAsync(tour.Id, now, ct)));
        else
            list.Skip("withinStartWindow", "DB", [AllViewersJoinedCheck]);

        if (robot is null)
        {
            list.Skip("reservationActive", "DB", ["noOpenIncident", "noUnresolvedCommand"]);
            list.Skip("reservationActive", "TELEMETRY", ["telemetryFresh", "mapContextMatches", RobotHasPoseCheck, "executionIdle",
                "robotLocalized", "motionReady"]);
        }
        else
        {
            AddIncident(list, incident);
            AddOpenCommand(list, openCommand);
            EvaluateTelemetry(list, snapshot, map, now, readinessShownOnly: holdAtStart, requirePose: true);
        }

        AddConsole(list, tour);

        if (includeConfirmation) AddConfirmations(list, confirmation);

        AddTransport(list);
        // D3: battery is shown, never blocks.
        list.Info("batteryInfo", "TELEMETRY", snapshot?.Report.BatteryPercent is { } battery
            ? $"Pin {battery:0.#}% (chỉ hiển thị, không chặn Start)." : "Robot chưa báo pin (chỉ hiển thị, không chặn Start).");
        return list.Result() with { OpensAt = opensAt };
    }

    /// <summary>
    /// The SRS §7 checks that still apply to a new command during a Tour (Next, and Retry leg). The Tour holds its robot, so
    /// the Start-only rows (READY, window, reservation, revision, map assignment, robot not held) no longer say anything:
    /// a later route test FAIL or a closed window must not strand a running Tour. Anything about the robot now stays.
    /// </summary>
    /// <paramref name="confirmation"/> adds the four on-site checks: the departure of a Tour opened with
    /// <c>holdAtStart</c> asks for them there instead of at Start.
    public async Task<TourStartChecks> EvaluateMovementAsync(Tour tour, Robot robot, MapVersion map, CancellationToken ct,
        TourStartConfirmation? confirmation = null, bool includeConfirmation = false)
    {
        // This Tour's own assistance is what Retry resolves, so it is not an incident against its own new command.
        var incident = await repository.HasRobotTourNeedingAssistanceAsync(robot.Id, tour.Id, ct);
        var openCommand = await robotCommands.HasOpenAsync(robot.Id, ct);
        var list = new Checklist();
        list.Add("robotNotNeedsInspection", "DB", !robot.NeedsInspection,
            robot.NeedsInspection ? "Robot đang chờ kiểm tra tại chỗ." : "Robot không chờ kiểm tra.");
        list.Add("robotDispatchEnabled", "DB", robot.IsDispatchEnabled,
            robot.IsDispatchEnabled ? "Robot được phép điều phối." : "Robot chưa được bật điều phối (IsDispatchEnabled = 0).");
        AddIncident(list, incident);
        AddOpenCommand(list, openCommand);
        // ADR-0100 update: the departure from the start, where the four on-site confirmations are asked, also needs a map pose.
        EvaluateTelemetry(list, telemetry.GetLatest().FirstOrDefault(item =>
            string.Equals(item.Robot.RobotCode, robot.RobotCode, StringComparison.Ordinal)), map, clock.GetUtcNow(),
            requirePose: tour.CurrentStep == TourRuntime.Initializing);
        AddConsole(list, tour);
        if (includeConfirmation) AddConfirmations(list, confirmation);
        AddTransport(list);
        return list.Result();
    }

    /// <summary>The waiting room before the published time, as the start checks and the early Start record show it.</summary>
    public static string ViewerPresenceDetail(TourViewerPresence viewers) =>
        viewers.Accepted == 0 ? "Tour không có điểm xem nào được duyệt."
        : viewers.Joined == viewers.Accepted ? $"Đủ {viewers.Accepted}/{viewers.Accepted} điểm xem đã vào phòng chờ."
        : $"Mới có {viewers.Joined}/{viewers.Accepted} điểm xem vào phòng chờ (chỉ cảnh báo, không chặn Start sớm).";

    // ADR-0042 open decision 3 (refined): no incident table, so a Tour holding the robot in NEEDS_ASSISTANCE stands
    // in for it. NeedsInspection is its own check (robotNotNeedsInspection) and is not reported twice.
    private static void AddIncident(Checklist list, bool incident) =>
        list.Add("noOpenIncident", "DB", !incident,
            incident ? "Một Tour đang giữ robot cần hỗ trợ (NEEDS_ASSISTANCE)." : "Không có sự cố đang mở.");

    private static void AddOpenCommand(Checklist list, bool openCommand) =>
        list.Add("noUnresolvedCommand", "DB", !openCommand,
            openCommand ? "Robot còn lệnh đang mở hoặc chưa rõ kết quả." : "Robot không còn lệnh đang mở.");

    private void AddConsole(Checklist list, Tour tour)
    {
        var connected = tour.OperatorUserId is { } operatorId ? consoles.IsConnected(operatorId) : null;
        list.Add("operatorConsoleConnected", "CONSOLE", connected == true,
            tour.OperatorUserId is null ? "Tour chưa có người vận hành."
            : connected is null ? "Chưa có nguồn theo dõi console của người vận hành."
            : connected.Value ? "Console của người vận hành đang kết nối." : "Console của người vận hành chưa kết nối.");
    }

    private void AddTransport(Checklist list) =>
        list.Add(TransportCheck, "CONFIG", settings.Enabled,
            settings.Enabled ? "Command transport đang bật." : "FleetCommands:Enabled = false nên backend không tạo lệnh cho robot.");

    /// <summary>
    /// The first instant Start is accepted. ScheduledStartAt − StartEarlyLimit: the early limit never exceeds the
    /// reservation buffer, so an early run starts inside the robot hold of the Tour's own shift (ADR-0050). A short-notice
    /// Tour opens when its robot hold does: a quick Tour holds from creation and its published time is its latest Start
    /// (ADR-0053); one held for a whole shift under ADR-0050 opens at the shift opening, still inside its hold.
    /// </summary>
    private DateTimeOffset StartOpensAt(Tour tour, TourRobotReservation? reservation) =>
        tour.IsShortNotice && reservation is not null && reservation.StartsAt < tour.ScheduledStartAt
            ? reservation.StartsAt : tour.ScheduledStartAt - settings.StartEarlyLimit;

    /// <summary>[<paramref name="earliest"/>, start + StartLateLimit].</summary>
    private bool Window(DateTimeOffset start, DateTimeOffset earliest, DateTimeOffset now, out string detail)
    {
        var latest = start + settings.StartLateLimit;
        detail = now < earliest
                ? earliest < start
                    ? $"Chưa tới giờ được Start; Start mở từ {(start - earliest).TotalMinutes:0} phút trước giờ bắt đầu."
                    : "Chưa tới giờ bắt đầu của Tour."
            : now > latest ? $"Đã quá {settings.StartLateLimit.TotalMinutes:0} phút sau giờ bắt đầu của Tour."
            : now < start ? "Đang trong khung Start sớm."
            : "Đang trong khung giờ được Start.";
        return now >= earliest && now <= latest;
    }

    private void EvaluateTelemetry(Checklist list, FleetTelemetrySnapshot? snapshot, MapVersion? map, DateTimeOffset now,
        bool readinessShownOnly = false, bool requirePose = false)
    {
        var age = snapshot is null ? (TimeSpan?)null : now - snapshot.ReceivedAt;
        var fresh = age is { } value && value <= settings.MaxTelemetryAge;
        list.Add("telemetryFresh", "TELEMETRY", fresh,
            age is null ? "Robot chưa báo telemetry."
            : fresh ? "Telemetry còn mới."
            : $"Telemetry nhận cách đây {age.Value.TotalSeconds:0.#} giây, quá {settings.MaxTelemetryAge.TotalSeconds:0} giây.");
        if (!fresh)
        {
            list.Skip("telemetryFresh", "TELEMETRY", requirePose
                ? ["mapContextMatches", RobotHasPoseCheck, "executionIdle", "robotLocalized", "motionReady"]
                : ["mapContextMatches", "executionIdle", "robotLocalized", "motionReady"]);
            return;
        }
        var report = snapshot!.Report;
        if (map is null)
            list.Skip("revisionStillSchedulable", "TELEMETRY", requirePose ? ["mapContextMatches", RobotHasPoseCheck] : ["mapContextMatches"]);
        else
        {
            var matches = report.MapKey == map.MapKey && report.FrameId == map.FrameId;
            list.Add("mapContextMatches", "TELEMETRY", matches,
                matches ? "Robot báo đúng bản đồ của tuyến." : "Robot báo bản đồ hoặc frame khác bản đồ của tuyến.");
            if (requirePose && !matches)
                list.Skip("mapContextMatches", "TELEMETRY", [RobotHasPoseCheck]);
            else if (requirePose)
            {
                // ADR-0100 update: AMCL gives no map pose until someone places the robot, so a pose on the route's map
                // in the last 30 s says a person did since navigation came on. Covariance is not judged here.
                var hasPose = HasRecentPose(snapshot, now);
                list.Add(RobotHasPoseCheck, "TELEMETRY", hasPose,
                    hasPose ? "Robot đang báo vị trí trên bản đồ của tuyến." : RobotNoPoseMessage);
            }
        }
        list.Add("executionIdle", "TELEMETRY", report.Status == "IDLE",
            report.Status == "IDLE" ? "Robot đang rảnh." : $"Robot đang {report.Status}, chưa rảnh.");
        if (readinessShownOnly)
        {
            list.Info("robotLocalized", "TELEMETRY", Shown(report.Localized, "Robot đã định vị.", "Robot báo chưa định vị."));
            list.Info("motionReady", "TELEMETRY", Shown(report.MotionReady, "Robot sẵn sàng di chuyển.", "Robot báo chưa sẵn sàng di chuyển."));
            return;
        }
        Reported(list, "robotLocalized", report.Localized, "Robot đã định vị.", "Robot báo chưa định vị.");
        Reported(list, "motionReady", report.MotionReady, "Robot sẵn sàng di chuyển.", "Robot báo chưa sẵn sàng di chuyển.");
    }

    /// <summary>ADR-0100 update: the robot reported a map pose, received and sampled within <see cref="PoseMaxAge"/>.</summary>
    public static bool HasRecentPose(FleetTelemetrySnapshot snapshot, DateTimeOffset now) =>
        snapshot.Report.Pose is { } pose && now - snapshot.ReceivedAt <= PoseMaxAge && now - pose.CapturedAt <= PoseMaxAge;

    /// <summary>
    /// The refusal code of a Start: <see cref="RobotNoPoseCode"/> when the missing map pose is the only precondition that
    /// failed, <see cref="TransportDisabledCode"/> when only the transport did, otherwise <see cref="FailedCode"/>.
    /// </summary>
    public static string StartRefusalCode(IReadOnlyCollection<string> blockedBy) =>
        blockedBy.Contains(RobotHasPoseCheck) && blockedBy.All(id => id is RobotHasPoseCheck or TransportCheck) ? RobotNoPoseCode
        : blockedBy.Any(id => id != TransportCheck) ? FailedCode : TransportDisabledCode;

    private static string Shown(bool? value, string yes, string no) =>
        $"{(value is null ? "Robot chưa báo." : value.Value ? yes : no)} Kiểm tra trước khi khởi hành; chưa chặn mở Tour.";

    private static void Reported(Checklist list, string id, bool? value, string yes, string no) =>
        list.Add(id, "TELEMETRY", value == true, value is null ? "Robot chưa báo." : value.Value ? yes : no);

    private static void AddConfirmations(Checklist list, TourStartConfirmation? confirmation)
    {
        Confirm(list, "robotPlaced", confirmation?.RobotPlaced);
        Confirm(list, "areaClear", confirmation?.AreaClear);
        Confirm(list, "attendantPresent", confirmation?.AttendantPresent);
        Confirm(list, "previewChecked", confirmation?.PreviewChecked);
    }

    private static void Confirm(Checklist list, string id, bool? value) =>
        list.Add(id, "OPERATOR_CONFIRMATION", value == true,
            value == true ? "Người vận hành đã xác nhận." : "Người vận hành chưa xác nhận.");

    private sealed class Checklist
    {
        private readonly List<ConflictCheck> checks = [];
        private readonly List<string> blockedBy = [];

        public void Add(string id, string source, bool passed, string detail)
        {
            checks.Add(new(id, passed, source, detail));
            if (!passed) blockedBy.Add(id);
        }

        /// <summary>Not evaluated: listed as not passed, kept out of the root causes.</summary>
        public void Skip(string prerequisite, string source, IEnumerable<string> ids)
        {
            foreach (var id in ids)
                checks.Add(new(id, false, source, $"Chưa kiểm tra vì {prerequisite} chưa đạt."));
        }

        public void Info(string id, string source, string detail) => checks.Add(new(id, true, source, detail));

        public TourStartChecks Result() => new(checks, checks.All(check => check.Passed), blockedBy);
    }
}
