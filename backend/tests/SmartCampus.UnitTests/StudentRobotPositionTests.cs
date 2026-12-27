using System.Security.Cryptography;
using System.Text;
using SmartCampus.Application.Common.Abstractions.FleetHead;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetHead.Models;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentRobotPosition;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0091: the Viewer read of the Tour robot position.</summary>
public sealed class StudentRobotPositionTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 8, 9, 0, 0, TimeSpan.Zero);
    private static readonly Guid TourId = Guid.NewGuid();
    private static readonly FleetSyncSettings Fleet = new(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(5),
        TimeSpan.FromSeconds(10), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(5));

    private static FleetTelemetrySnapshot Snapshot(string robot, double x, DateTimeOffset received, string map = "campus-f1") =>
        new(new FleetRobotIdentity(robot, "PHYSICAL", "Robot " + robot, false, map, "map"),
            new FleetTelemetryReport(robot, Guid.NewGuid(), 1, received, map, "map", new FleetPose(x, 2, 0.5, received.AddSeconds(-1)),
                "IDLE", null, true, true, null, 80),
            received);

    private static GetStudentRobotPositionQueryHandler Handler(FakeAccess access, string? robotCode,
        IReadOnlyList<FleetTelemetrySnapshot> telemetry, HeadRobotStatus? head = null, bool enabled = true) =>
        new(access, new FakeReader(robotCode), new FakeTelemetry(telemetry),
            new FakeHead(head ?? new HeadRobotStatus(false, null, null, null)), new FakeCodes(),
            new InvitationSettings(enabled, 24), Fleet, new FixedClock(Now));

    private static Task<StudentRobotPosition?> Ask(GetStudentRobotPositionQueryHandler handler, string? token = "token") =>
        handler.Handle(new GetStudentRobotPositionQuery(TourId, token), CancellationToken.None);

    [Fact]
    public async Task ReturnsOnlyTheTourRobot_AmongSeveralRobots()
    {
        var position = await Ask(Handler(new FakeAccess(), "robot_02",
            [Snapshot("robot_01", 1, Now), Snapshot("robot_02", 7, Now, "campus-f2")]));

        Assert.Equal(new StudentRobotPosition(7, 2, 0.5, null, false, Now.AddSeconds(-1), "campus-f2"), position);
    }

    [Fact]
    public async Task OldTelemetry_IsMarkedStale_UnderTheFleetSyncFreshnessRule()
    {
        var position = await Ask(Handler(new FakeAccess(), "robot_01", [Snapshot("robot_01", 1, Now.AddSeconds(-11))]));

        Assert.True(position!.Stale);
    }

    [Fact]
    public async Task NoRunningTourRobot_OrNoPose_IsNullData()
    {
        Assert.Null(await Ask(Handler(new FakeAccess(), null, [Snapshot("robot_01", 1, Now)]))); // READY, COMPLETED, no robot
        Assert.Null(await Ask(Handler(new FakeAccess(), "robot_01", []))); // the robot never reported
        var noPose = Snapshot("robot_01", 1, Now);
        noPose = noPose with { Report = noPose.Report with { Pose = null } };
        Assert.Null(await Ask(Handler(new FakeAccess(), "robot_01", [noPose])));
    }

    private static FleetTelemetrySnapshot WithPath(FleetTelemetrySnapshot snapshot, DateTimeOffset capturedAt, bool carried = false)
    {
        var path = new FleetPlannedPath(capturedAt, [new FleetPathPoint(1, 2), new FleetPathPoint(4, 2), new FleetPathPoint(4, 6)]);
        return carried
            ? snapshot with { CarriedPlannedPath = path }
            : snapshot with { Report = snapshot.Report with { PlannedPath = path } };
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)] // carried over from an earlier report of the same leg (ADR-0082 item 5)
    public async Task FreshPlannedPath_IsReturned_InTheMapFrame(bool carried)
    {
        var position = await Ask(Handler(new FakeAccess(), "robot_01",
            [WithPath(Snapshot("robot_01", 1, Now), Now.AddSeconds(-2), carried)]));

        Assert.Equal([new FleetPathPoint(1, 2), new FleetPathPoint(4, 2), new FleetPathPoint(4, 6)], position!.PlannedPath);
    }

    [Fact]
    public async Task PlannedPath_OlderThanPoseFreshness_OrAbsent_IsNull()
    {
        var old = await Ask(Handler(new FakeAccess(), "robot_01", [WithPath(Snapshot("robot_01", 1, Now), Now.AddSeconds(-6))]));
        var none = await Ask(Handler(new FakeAccess(), "robot_01", [Snapshot("robot_01", 1, Now)]));

        Assert.Null(old!.PlannedPath);
        Assert.Null(none!.PlannedPath);
    }

    [Fact]
    public async Task PlannedPath_OfAnotherRobot_IsNeverReturned()
    {
        var position = await Ask(Handler(new FakeAccess(), "robot_02",
            [WithPath(Snapshot("robot_01", 1, Now), Now), Snapshot("robot_02", 7, Now)]));

        Assert.Null(position!.PlannedPath);
    }

    [Theory]
    [InlineData(false, "token")] // Student access switched off
    [InlineData(true, null)]
    [InlineData(true, "")]
    public async Task InvalidSession_GetsTheSameRefusalAsTheView(bool enabled, string? token)
    {
        var handler = Handler(new FakeAccess(), "robot_01", [Snapshot("robot_01", 1, Now)], enabled: enabled);
        var error = await Assert.ThrowsAsync<UnauthorizedException>(() => Ask(handler, token));
        Assert.Equal("Mã truy cập hoặc phiên không hợp lệ, đã hết hạn hoặc bị thu hồi.", error.Message);
    }

    [Fact]
    public async Task SessionOfAnotherTour_IsRefused_BeforeAnyRobotIsRead()
    {
        var reader = new FakeReader("robot_01");
        var handler = new GetStudentRobotPositionQueryHandler(new FakeAccess { Access = null }, reader,
            new FakeTelemetry([Snapshot("robot_01", 1, Now)]), new FakeHead(new HeadRobotStatus(false, null, null, null)),
            new FakeCodes(), new InvitationSettings(true, 24), Fleet, new FixedClock(Now));

        await Assert.ThrowsAsync<UnauthorizedException>(() => Ask(handler));
        Assert.Equal(0, reader.Reads);
    }

    [Fact]
    public async Task HeadYaw_IsTheRobotYawPlusTheReferencedPan()
    {
        var head = new HeadRobotStatus(true, Now, new HeadStateReport("IDLE", true, 90, 0, Now), Now);
        var position = await Ask(Handler(new FakeAccess(), "robot_01", [Snapshot("robot_01", 1, Now)], head));

        Assert.Equal(0.5 + Math.PI / 2, position!.HeadYaw!.Value, 9);
    }

    [Theory]
    [InlineData(false, true, 30.0)] // head channel not connected
    [InlineData(true, false, 30.0)] // PAN angle not referenced
    [InlineData(true, true, null)]
    public void HeadYaw_IsNull_WithoutAReferencedPanAngle(bool connected, bool referenced, double? pan) =>
        Assert.Null(GetStudentRobotPositionQueryHandler.HeadYaw(0,
            new HeadRobotStatus(connected, Now, new HeadStateReport("IDLE", referenced, pan, 0, Now), Now)));

    [Fact]
    public void HeadYaw_WrapsIntoMinusPiToPi()
    {
        var yaw = GetStudentRobotPositionQueryHandler.HeadYaw(3.0,
            new HeadRobotStatus(true, Now, new HeadStateReport("IDLE", true, 90, 0, Now), Now))!.Value;
        Assert.InRange(yaw, -Math.PI, Math.PI);
        Assert.Equal(3.0 + Math.PI / 2 - 2 * Math.PI, yaw, 9);
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private sealed class FakeReader(string? robotCode) : IStudentRobotPositionReader
    {
        public int Reads { get; private set; }

        public Task<string?> FindRunningTourRobotCodeAsync(Guid tourId, CancellationToken ct)
        {
            Reads++;
            return Task.FromResult(robotCode);
        }
    }

    private sealed class FakeTelemetry(IReadOnlyList<FleetTelemetrySnapshot> latest) : IFleetTelemetryStore
    {
        public IReadOnlyList<FleetTelemetrySnapshot> GetLatest() => latest;
        public Task<FleetTelemetryApplyResult> ApplyAsync(FleetTelemetrySnapshot snapshot, CancellationToken cancellationToken) =>
            throw new NotSupportedException();
        public void RecordRejected(string robotCode, FleetRejectedReport report) => throw new NotSupportedException();
        public FleetRejectedReport? GetLatestRejected(string robotCode) => throw new NotSupportedException();
    }

    private sealed class FakeHead(HeadRobotStatus status) : IHeadCommandChannel
    {
        public Guid Epoch => Guid.Empty;
        public HeadRobotStatus GetStatus(string robotCode) => status;
        public HeadCommand Enqueue(string robotCode, HeadCommandSpec spec) => throw new NotSupportedException();
        public Task<HeadPollBatch> PollAsync(string robotCode, Guid? epoch, long afterSeq, TimeSpan wait, HeadStateReport? head,
            CancellationToken cancellationToken) => throw new NotSupportedException();
        public bool IsRobotConnected(string robotCode) => throw new NotSupportedException();
    }

    private sealed class FakeAccess : IStudentAccessRepository
    {
        public StudentQuestionAccess? Access { get; set; } = new(Guid.NewGuid(), "RUNNING", "INDIVIDUAL");

        public Task<StudentQuestionAccess?> FindQuestionAccessAsync(Guid tourId, byte[] tokenHash, DateTimeOffset now,
            CancellationToken ct) => Task.FromResult(Access);

        public Task<Guid?> FindInvitationIdAsync(Guid tourId, byte[] codeHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid?> FindSessionInvitationIdAsync(Guid tourId, byte[] tokenHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Guid?> FindDeviceInvitationIdAsync(Guid tourId, byte[] deviceTokenHash, CancellationToken ct) => throw new NotSupportedException();
        public Task<Invitation?> LoadAsync(Guid invitationId, CancellationToken ct) => throw new NotSupportedException();
        public Task CloseExpiredAsync(Guid invitationId, DateTimeOffset now, CancellationToken ct) => throw new NotSupportedException();
        public void Add(BrowserSession session) => throw new NotSupportedException();
        public Task<bool> HasEnteredAsync(Guid invitationId, CancellationToken ct) => throw new NotSupportedException();
        public void AddAudit(AuditLog audit) => throw new NotSupportedException();
    }

    private sealed class FakeCodes : IInvitationCodeService
    {
        public byte[] Hash(string code) => SHA256.HashData(Encoding.UTF8.GetBytes(code));
        public InvitationCode Create(Guid invitationId, int version) => throw new NotSupportedException();
        public string Reveal(Guid invitationId, int version, byte[] protectedCode) => throw new NotSupportedException();
    }
}
