using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;
using SmartCampus.UnitTests.Support;

namespace SmartCampus.UnitTests;

/// <summary>
/// What poll, a robot result and the sweeper do to the commands outside a Tour: navigation, POI check, LoadMap. Tour, mapping
/// and route test commands have their own suites; <c>*SqlTests</c> run the same flows on SQL Server.
/// </summary>
public sealed class FleetCommandFlowTests
{
    private static readonly DateTimeOffset T0 = new(2026, 12, 1, 8, 0, 0, TimeSpan.Zero);
    private static readonly Guid MapId = Guid.NewGuid();
    private readonly Robot robot = new() { Id = Guid.NewGuid(), RobotCode = "robot-01", SourceType = "PHYSICAL", NavActive = true };
    private readonly TestClock clock = new(T0);
    private readonly Guid stream = Guid.NewGuid();
    private readonly FleetCommandHarness fleet;

    public FleetCommandFlowTests()
    {
        fleet = new FleetCommandHarness(robot, clock);
        HearRobot();
    }

    // ---- Poll

    [Fact]
    public async Task Poll_FromAStreamThatIsNotTheCurrentTelemetry_IsRefused_ButConfigurationCommandsStillGoOut()
    {
        var other = Guid.NewGuid();
        Assert.Equal("STREAM_NOT_CURRENT", (await Assert.ThrowsAsync<ConflictException>(() => fleet.PollAsync(other))).Code);
        clock.Now = T0.AddSeconds(3);
        Assert.Equal("STREAM_NOT_CURRENT", (await Assert.ThrowsAsync<ConflictException>(() => fleet.PollAsync(stream))).Code);

        var startNav = Queue(RobotCommand.StartNav(robot.Id, T0, null));
        Assert.Same(startNav, (await fleet.PollAsync(other)).Command);
        Assert.Equal((RobotCommandStates.Delivered, (Guid?)other), (startNav.State, startNav.DeliveredStreamId));
        Assert.Equal(clock.Now, fleet.Polls.LastPollAt(robot.Id));
    }

    [Fact]
    public async Task Poll_WithNothingToDo_AnswersNothing() => Assert.Null((await fleet.PollAsync(stream)).Command);

    [Theory]
    [InlineData(RobotCommandKinds.StartNav, true)]
    [InlineData(RobotCommandKinds.StopNav, true)]
    [InlineData(RobotCommandKinds.SetInitialPose, false)]
    public async Task Poll_FromANewStream_RedeliversOnlyStartNavAndStopNav(string kind, bool redelivered)
    {
        var command = Queue(Nav(kind));
        await fleet.PollAsync(stream);
        clock.Now = T0.AddSeconds(5);
        var restarted = Guid.NewGuid();

        var answer = (await fleet.PollAsync(restarted)).Command;

        Assert.Equal(redelivered ? command : null, answer);
        Assert.Equal(redelivered ? restarted : stream, command.DeliveredStreamId);
        Assert.Equal((RobotCommandStates.Delivered, (DateTimeOffset?)T0), (command.State, command.DeliveredAt));
    }

    [Theory]
    [InlineData(RobotCommandKinds.StartNav, 331, "NAV_TIMEOUT")]
    [InlineData(RobotCommandKinds.StopNav, 91, "NAV_STOP_TIMEOUT")]
    [InlineData(RobotCommandKinds.SetInitialPose, 91, "INITIAL_POSE_TIMEOUT")]
    public async Task PollAndSweep_CloseADeliveredNavCommandPastItsWindow_AndOnlyNavLeavesANavigationError(string kind, int seconds, string reason)
    {
        foreach (var sweep in new[] { false, true })
        {
            fleet.Commands.Commands.Clear();
            fleet.Notices.NavUpdates.Clear();
            (robot.LastNavErrorCode, robot.LastNavErrorMessage, robot.LastNavErrorAt) = (null, null, null);
            clock.Now = T0;
            var command = Queue(Nav(kind));
            command.Deliver(stream, T0);
            clock.Now = T0.AddSeconds(seconds - 1);
            if (sweep) Assert.False(await fleet.SweepAsync(command));
            clock.Now = T0.AddSeconds(seconds);

            if (sweep) Assert.True(await fleet.SweepAsync(command));
            else Assert.Null((await fleet.PollAsync(stream)).Command);

            Assert.Equal((RobotCommandStates.Failed, reason, (DateTimeOffset?)clock.Now), (command.State, command.ReasonCode, command.CompletedAt));
            if (kind == RobotCommandKinds.SetInitialPose)
            {
                Assert.Null(robot.LastNavErrorCode);
                Assert.Empty(fleet.Notices.NavUpdates);
            }
            else
            {
                Assert.Equal((reason, "Quá thời gian chờ phản hồi lệnh dẫn đường.", (DateTimeOffset?)clock.Now),
                    (robot.LastNavErrorCode, robot.LastNavErrorMessage, robot.LastNavErrorAt));
                Assert.Equal((robot.Id, true, (string?)null), Assert.Single(fleet.Notices.NavUpdates));
            }
        }
    }

    [Fact]
    public async Task PollAndSweep_ExpireANavCommandTheRobotNeverTook()
    {
        foreach (var sweep in new[] { false, true })
        {
            fleet.Commands.Commands.Clear();
            clock.Now = T0;
            var command = Queue(Nav(RobotCommandKinds.StopNav));
            clock.Now = T0.AddSeconds(91);
            if (sweep) Assert.True(await fleet.SweepAsync(command));
            else Assert.Null((await fleet.PollAsync(stream)).Command);
            Assert.Equal((RobotCommandStates.Expired, "NAV_STOP_TIMEOUT"), (command.State, command.ReasonCode));
        }
    }

    [Fact]
    public async Task Poll_DeliversThePoiCheckOnlyToAReadyRobot_AndTheRunStartsRunning()
    {
        var (goTo, run) = PoiCheck();
        HearRobot(localized: false);
        Assert.Null((await fleet.PollAsync(stream)).Command);
        HearRobot(status: "MOVING");
        Assert.Null((await fleet.PollAsync(stream)).Command);
        HearRobot();
        robot.NavActive = false;
        Assert.Null((await fleet.PollAsync(stream)).Command);
        Assert.Equal((RobotCommandStates.Pending, PoiCheckRunStatuses.Queued), (goTo.State, run.Status));
        Assert.Empty(fleet.Audits);

        robot.NavActive = true;
        Assert.Same(goTo, (await fleet.PollAsync(stream)).Command);
        Assert.Same(goTo, (await fleet.PollAsync(stream)).Command);

        Assert.Equal((RobotCommandStates.Delivered, PoiCheckRunStatuses.Running), (goTo.State, run.Status));
        AssertAudit(run, "POI_CHECK_RUN_RUNNING", "DELIVERED");
        Assert.Equal((run.Id, PoiCheckRunStatuses.Running, (string?)null), Assert.Single(fleet.Notices.RunUpdates));
    }

    [Fact]
    public async Task Poll_DeliveringAPoiCheckWhoseRunHasEnded_LeavesTheRunAlone()
    {
        var (goTo, run) = PoiCheck();
        run.Status = PoiCheckRunStatuses.Cancelled;
        Assert.Same(goTo, (await fleet.PollAsync(stream)).Command);
        Assert.Equal(PoiCheckRunStatuses.Cancelled, run.Status);
        Assert.Empty(fleet.Audits);
    }

    [Fact]
    public async Task PollAndSweep_ExpireAPoiCheckTheRobotNeverTook_WithoutACancel()
    {
        foreach (var sweep in new[] { false, true })
        {
            Reset();
            var (goTo, run) = PoiCheck();
            clock.Now = T0.AddSeconds(31);
            HearRobot();
            if (sweep) Assert.True(await fleet.SweepAsync(goTo));
            else Assert.Null((await fleet.PollAsync(stream)).Command);

            Assert.Equal((RobotCommandStates.Expired, "EXPIRED"), (goTo.State, goTo.ReasonCode));
            Assert.Same(goTo, Assert.Single(fleet.Commands.Commands));
            AssertTimedOut(run, "EXPIRED");
        }
    }

    [Fact]
    public async Task PollAndSweep_FailAPoiCheckWithoutAResult_AndQueueOneCancelByTarget()
    {
        foreach (var sweep in new[] { false, true })
        {
            Reset();
            var (goTo, run) = PoiCheck();
            await fleet.PollAsync(stream);
            goTo.Accept(T0);
            fleet.Audits.Clear();
            fleet.Notices.RunUpdates.Clear();
            clock.Now = T0.AddSeconds(601);
            HearRobot();

            if (sweep) Assert.True(await fleet.SweepAsync(goTo));
            var delivered = (await fleet.PollAsync(stream)).Command;

            Assert.Equal((RobotCommandStates.Failed, "LEG_RESULT_TIMEOUT"), (goTo.State, goTo.ReasonCode));
            AssertTimedOut(run, "LEG_RESULT_TIMEOUT");
            var cancel = Assert.Single(fleet.Commands.Commands, command => command.Kind == RobotCommandKinds.Cancel);
            Assert.Equal((goTo.Id, RobotCommandPurposes.PoiCheck, (Guid?)null), (cancel.TargetCommandId, cancel.Purpose, cancel.IssuedByUserId));
            Assert.Same(cancel, delivered);
            Assert.Equal((RobotCommandStates.Delivered, (Guid?)stream), (cancel.State, cancel.DeliveredStreamId));
        }
    }

    [Fact]
    public async Task Poll_SendsTheOpenCancelBeforeItsPoiCheck_AndANewStreamMakesItUnknown()
    {
        var (goTo, _) = PoiCheck();
        await fleet.PollAsync(stream);
        var cancel = Queue(RobotCommand.CancelOf(goTo, T0, null));
        Assert.Same(cancel, (await fleet.PollAsync(stream)).Command);
        Assert.Same(cancel, (await fleet.PollAsync(stream)).Command);

        var restarted = Guid.NewGuid();
        HearRobot(from: restarted);
        var next = (await fleet.PollAsync(restarted)).Command;

        Assert.Equal((RobotCommandStates.Unknown, "STREAM_CHANGED", false), (cancel.State, cancel.ReasonCode, cancel.IsOpen));
        Assert.Equal((RobotCommandStates.Failed, "STREAM_CHANGED"), (goTo.State, goTo.ReasonCode));
        Assert.NotNull(next);
        Assert.NotSame(cancel, next);
        Assert.Equal(goTo.Id, next.TargetCommandId);
    }

    [Fact]
    public async Task Sweep_AStandalonePoiCancelTheOldStreamTook_TurnsUnknown_AndAPendingOneWaits()
    {
        var (goTo, run) = PoiCheck();
        goTo.Finish(RobotCommandStates.Failed, T0, "X");
        run.Status = PoiCheckRunStatuses.Cancelled;
        var cancel = Queue(RobotCommand.CancelOf(goTo, T0, null));
        clock.Now = T0.AddHours(1);
        Assert.False(await fleet.SweepAsync(cancel));
        cancel.Deliver(stream, clock.Now);
        Assert.False(await fleet.SweepAsync(cancel));
        HearRobot(from: Guid.NewGuid());

        Assert.True(await fleet.SweepAsync(cancel));

        Assert.Equal((RobotCommandStates.Unknown, "STREAM_CHANGED", false), (cancel.State, cancel.ReasonCode, cancel.IsOpen));
        Assert.Empty(fleet.Audits);
    }

    [Fact]
    public async Task Sweep_ACommandThatIsGone_DoesNothing() =>
        Assert.False(await fleet.SweepAsync(RobotCommand.StartNav(robot.Id, T0, null)));

    // ---- Results: the rules every command outside a Tour shares

    [Theory]
    [InlineData(RobotCommandKinds.StartNav)]
    [InlineData(RobotCommandKinds.SetInitialPose)]
    [InlineData(RobotCommandKinds.LoadMap)]
    [InlineData(RobotCommandKinds.GoTo)]
    public async Task Report_SharedRules_NoLeg_DeliveredFirst_SameStream_RepeatsAreIdempotent(string kind)
    {
        var command = kind switch
        {
            RobotCommandKinds.GoTo => PoiCheck().GoTo,
            RobotCommandKinds.LoadMap => Queue(LoadMap()),
            _ => Queue(Nav(kind))
        };
        await AssertConflict("RESULT_CONFLICT", Accepted(command) with { LegId = Guid.NewGuid() });
        await AssertConflict("RESULT_PHASE_NOT_ALLOWED", Accepted(command));
        command.Deliver(stream, T0);
        var fromAnotherStream = Accepted(command) with { StreamId = Guid.NewGuid() };
        if (kind == RobotCommandKinds.StartNav) Assert.False((await fleet.ReportAsync(fromAnotherStream)).Duplicate);
        else
        {
            await AssertConflict("RESULT_STREAM_MISMATCH", fromAnotherStream);
            Assert.Equal((true, false, RobotCommandStates.Accepted), Ack(await fleet.ReportAsync(Accepted(command))));
        }
        Assert.Equal((RobotCommandStates.Accepted, (DateTimeOffset?)T0), (command.State, command.AcceptedAt));
        Assert.Equal((true, true, RobotCommandStates.Accepted), Ack(await fleet.ReportAsync(Accepted(command))));
        await AssertConflict("RESULT_PHASE_NOT_ALLOWED", Rejected(command, "BUSY"));

        Assert.Equal((true, false, RobotCommandStates.Failed), Ack(await fleet.ReportAsync(Terminal(command, RobotCommandStates.Failed, "BROKEN"))));
        Assert.Equal((true, true, RobotCommandStates.Failed), Ack(await fleet.ReportAsync(Terminal(command, RobotCommandStates.Failed, "BROKEN"))));
        await AssertConflict("RESULT_CONFLICT", Terminal(command, RobotCommandStates.Failed, "OTHER"));
        await AssertConflict("RESULT_CONFLICT", Terminal(command, RobotCommandStates.Arrived));
    }

    [Theory]
    [InlineData(RobotCommandKinds.StartNav)]
    [InlineData(RobotCommandKinds.SetInitialPose)]
    [InlineData(RobotCommandKinds.LoadMap)]
    [InlineData(RobotCommandKinds.GoTo)]
    public async Task Report_ARejection_IsRecordedOnce(string kind)
    {
        var command = kind switch
        {
            RobotCommandKinds.GoTo => PoiCheck().GoTo,
            RobotCommandKinds.LoadMap => Queue(LoadMap()),
            _ => Queue(Nav(kind))
        };
        command.Deliver(stream, T0);
        Assert.Equal((true, false, RobotCommandStates.Rejected), Ack(await fleet.ReportAsync(Rejected(command, "BUSY"))));
        Assert.Equal((true, true, RobotCommandStates.Rejected), Ack(await fleet.ReportAsync(Rejected(command, "BUSY"))));
        await AssertConflict("RESULT_CONFLICT", Rejected(command, "OTHER"));
    }

    [Fact]
    public async Task Report_ForAnUnknownCommandOrAnotherRobot_IsNotFound()
    {
        var command = Queue(Nav(RobotCommandKinds.StartNav));
        command.Deliver(stream, T0);
        var missing = await Assert.ThrowsAsync<NotFoundException>(() => fleet.ReportAsync(Accepted(command) with { CommandId = Guid.NewGuid() }));
        var foreign = await Assert.ThrowsAsync<NotFoundException>(() => fleet.ReportAsync(Accepted(command) with { RobotCode = "robot-02" }));
        Assert.Equal(("COMMAND_NOT_FOUND", "COMMAND_NOT_FOUND"), (missing.Code, foreign.Code));
        Assert.Equal(RobotCommandStates.Delivered, command.State);
    }

    // ---- Results: navigation

    [Theory]
    [InlineData(RobotCommandKinds.StartNav, null, true)]
    [InlineData(RobotCommandKinds.StopNav, null, false)]
    [InlineData(RobotCommandKinds.StopNav, true, true)]
    public async Task Report_NavArrived_SetsNavActive_AndClearsTheLastError(string kind, bool? reported, bool expected)
    {
        robot.NavActive = !expected;
        (robot.LastNavErrorCode, robot.LastNavErrorMessage, robot.LastNavErrorAt) = ("OLD", "old", T0);
        var command = Delivered(Nav(kind));
        clock.Now = T0.AddSeconds(5);

        await fleet.ReportAsync(Terminal(command, RobotCommandStates.Arrived) with { MapLoad = NavPayload(reported) });

        Assert.Equal((expected, (DateTimeOffset?)clock.Now), (robot.NavActive, robot.NavChangedAt));
        Assert.Equal((null, null, null), (robot.LastNavErrorCode, robot.LastNavErrorMessage, robot.LastNavErrorAt));
        Assert.Equal((robot.Id, expected, (string?)null), Assert.Single(fleet.Notices.NavUpdates));
    }

    [Theory]
    [InlineData(RobotCommandKinds.StartNav, null, "NAV_START_FAILED")]
    [InlineData(RobotCommandKinds.StopNav, null, "NAV_STOP_FAILED")]
    [InlineData(RobotCommandKinds.StartNav, "NAV2_DOWN", "NAV2_DOWN")]
    public async Task Report_NavFailed_RecordsTheErrorAndTheRobotsLogTail(string kind, string? reason, string expected)
    {
        var command = Delivered(Nav(kind));

        await fleet.ReportAsync(Terminal(command, RobotCommandStates.Failed, reason) with { MapLoad = NavPayload(false, "tail") });

        Assert.Equal((false, (DateTimeOffset?)T0), (robot.NavActive, robot.NavChangedAt));
        Assert.Equal((expected, "tail", (DateTimeOffset?)T0), (robot.LastNavErrorCode, robot.LastNavErrorMessage, robot.LastNavErrorAt));
        Assert.Equal((robot.Id, false, (string?)null), Assert.Single(fleet.Notices.NavUpdates));
    }

    [Fact]
    public async Task Report_NavFailedWithoutANavState_LeavesNavActiveAsItWas()
    {
        var command = Delivered(Nav(RobotCommandKinds.StopNav));
        await fleet.ReportAsync(Terminal(command, RobotCommandStates.Failed));
        Assert.Equal((true, (DateTimeOffset?)null), (robot.NavActive, robot.NavChangedAt));
    }

    [Theory]
    [InlineData(null, "REJECTED")]
    [InlineData("BUSY", "BUSY")]
    public async Task Report_NavRejected_RecordsTheError(string? reason, string expected)
    {
        var command = Delivered(Nav(RobotCommandKinds.StartNav));
        await fleet.ReportAsync(Rejected(command, reason) with { MapLoad = NavPayload(null, "tail") });
        Assert.Equal((expected, "tail", (DateTimeOffset?)T0), (robot.LastNavErrorCode, robot.LastNavErrorMessage, robot.LastNavErrorAt));
        Assert.Single(fleet.Notices.NavUpdates);
    }

    // ---- Results: LoadMap

    [Fact]
    public async Task Report_LoadMapArrived_MustNameTheSameMapAndPackage()
    {
        var command = Delivered(LoadMap());
        var arrived = Terminal(command, RobotCommandStates.Arrived);
        await AssertConflict("RESULT_CONFLICT", arrived with { MapLoad = new(Guid.NewGuid(), null, null, null, true) });
        await AssertConflict("RESULT_CONFLICT", arrived with { MapLoad = new(MapId, new string('b', 64), null, null, true) });
        Assert.Equal(RobotCommandStates.Delivered, command.State);

        var sha = Convert.ToHexString(command.PackageSha256!);
        await fleet.ReportAsync(arrived with { MapLoad = new(MapId, $" {sha} ", null, null, true) });

        Assert.Equal(RobotCommandStates.Arrived, command.State);
        Assert.Equal((robot.Id, (Guid?)MapId, command.PackageSha256, T0), fleet.Commands.LastLoadSuccess);
        Assert.Null(fleet.Commands.LastLoadFailure);
    }

    [Theory]
    [InlineData("REJECTED", null, "REJECTED")]
    [InlineData("REJECTED", "BUSY", "BUSY")]
    [InlineData("FAILED", null, "LOAD_FAILED")]
    [InlineData("FAILED", "SHA_MISMATCH", "SHA_MISMATCH")]
    [InlineData("CANCELLED", null, null)]
    public async Task Report_LoadMapThatDidNotLoad_RecordsTheFailure_ExceptACancelledOne(string answer, string? reason, string? recorded)
    {
        var command = Delivered(LoadMap());
        await fleet.ReportAsync(answer == "REJECTED" ? Rejected(command, reason) : Terminal(command, answer, reason));
        Assert.Equal((answer, false), (command.State, command.IsOpen));
        Assert.Equal(recorded, fleet.Commands.LastLoadFailure?.Reason);
        Assert.Null(fleet.Commands.LastLoadSuccess);
    }

    // ---- Results: POI check

    [Theory]
    [InlineData(1.0, 2.0, "Arrived", null, null, "POI_CHECK_RUN_ARRIVED", "Arrived")]
    [InlineData(3.0, 2.0, "Deviated", "FAIL", "POSE_DEVIATION", "POI_CHECK_RUN_DEVIATED", "POSE_DEVIATION")]
    public async Task Report_PoiCheckArrived_MeasuresThePose(double x, double y, string status, string? result, string? code, string action, string resultCode)
    {
        var (goTo, run) = PoiCheck(running: true);
        clock.Now = T0.AddSeconds(20);

        await fleet.ReportAsync(Terminal(goTo, RobotCommandStates.Arrived) with { ArrivedPose = new(x, y, 90, "map", MapId) });

        Assert.Equal((status, result, code), (run.Status, run.Result, run.FailureCode));
        Assert.Equal((x, y, (double?)90), (run.ArrivedX, run.ArrivedY, run.ArrivedYawDeg));
        Assert.Equal(Math.Abs(x - 1.0), run.DistanceErrorM!.Value, 6);
        Assert.Equal(90, run.YawErrorDeg!.Value, 6);
        Assert.Equal(status == PoiCheckRunStatuses.Arrived ? null : clock.Now, run.FinishedAt);
        Assert.Equal(status == PoiCheckRunStatuses.Arrived, run.FailureMessage is null);
        AssertAudit(run, action, resultCode);
        Assert.Equal((run.Id, status, result), Assert.Single(fleet.Notices.RunUpdates));
    }

    [Theory]
    [InlineData(true, "MAP_MISMATCH", "Bản đồ hoặc frameId khi robot tới điểm không khớp bản đồ của POI.")]
    [InlineData(false, "MISSING_ARRIVED_POSE", "Robot báo ARRIVED nhưng thiếu tọa độ arrivedPose.")]
    public async Task Report_PoiCheckArrivedOnAnotherMapOrWithoutAPose_Fails(bool withPose, string code, string message)
    {
        var (goTo, run) = PoiCheck(running: true);
        await fleet.ReportAsync(Terminal(goTo, RobotCommandStates.Arrived) with { ArrivedPose = withPose ? new(1, 2, 0, "map", Guid.NewGuid()) : null });
        Assert.Equal((PoiCheckRunStatuses.Failed, "FAIL", code, message, (DateTimeOffset?)T0),
            (run.Status, run.Result, run.FailureCode, run.FailureMessage, run.FinishedAt));
        Assert.Null(run.DistanceErrorM);
        AssertAudit(run, "POI_CHECK_RUN_FAILED", code);
    }

    [Theory]
    [InlineData("REJECTED", null, "Failed", "REJECTED", "Robot từ chối lệnh kiểm tra POI.", "POI_CHECK_RUN_FAILED")]
    [InlineData("REJECTED", "NOT_READY", "Failed", "NOT_READY", "Robot từ chối lệnh kiểm tra POI.", "POI_CHECK_RUN_FAILED")]
    [InlineData("FAILED", null, "Failed", "NAVIGATION_FAILED", "Robot điều hướng tới POI thất bại.", "POI_CHECK_RUN_FAILED")]
    [InlineData("FAILED", "NAV2_ABORTED", "Failed", "NAV2_ABORTED", "Robot điều hướng tới POI thất bại.", "POI_CHECK_RUN_FAILED")]
    [InlineData("CANCELLED", null, "Cancelled", "CANCELLED", "Lệnh kiểm tra POI đã bị hủy.", "POI_CHECK_RUN_CANCELLED")]
    public async Task Report_PoiCheckThatDidNotArrive_EndsTheRunAsFail(string answer, string? reason, string status, string code, string message, string action)
    {
        var (goTo, run) = PoiCheck(running: true);
        await fleet.ReportAsync(answer == "REJECTED" ? Rejected(goTo, reason) : Terminal(goTo, answer, reason));
        Assert.Equal((status, "FAIL", code, message, (DateTimeOffset?)T0), (run.Status, run.Result, run.FailureCode, run.FailureMessage, run.FinishedAt));
        AssertAudit(run, action, code);
        Assert.Equal((run.Id, status, "FAIL"), Assert.Single(fleet.Notices.RunUpdates));
    }

    [Fact]
    public async Task Report_PoiCheckEnded_ClosesItsOpenCancel_AndARunAlreadyEndedStaysAsItWas()
    {
        var (goTo, run) = PoiCheck(running: true);
        var cancel = Queue(RobotCommand.CancelOf(goTo, T0, null));
        cancel.Deliver(stream, T0);
        run.Status = PoiCheckRunStatuses.Cancelled;

        await fleet.ReportAsync(Terminal(goTo, RobotCommandStates.Arrived) with { ArrivedPose = new(1, 2, 0, "map", MapId) });

        Assert.Equal((RobotCommandStates.Unknown, RobotCommand.LegEndedReason, false), (cancel.State, cancel.ReasonCode, cancel.IsOpen));
        Assert.Equal((PoiCheckRunStatuses.Cancelled, (double?)null), (run.Status, run.ArrivedX));
        Assert.Empty(fleet.Audits);
        Assert.Empty(fleet.Notices.RunUpdates);
    }

    [Fact]
    public async Task Report_AfterAPoiCheckTimedOut_ALateTerminalOfTheSameKindConflicts()
    {
        var (goTo, run) = PoiCheck(running: true);
        goTo.Finish(RobotCommandStates.Failed, T0, "LEG_RESULT_TIMEOUT");
        run.Status = PoiCheckRunStatuses.TimedOut;
        await AssertConflict("RESULT_CONFLICT", Terminal(goTo, RobotCommandStates.Arrived));
        Assert.Equal(PoiCheckRunStatuses.TimedOut, run.Status);
    }

    [Theory]
    [InlineData(CommandResultPhases.Accepted, RobotCommandStates.Unknown, RobotCommand.LegEndedReason)]
    [InlineData(CommandResultPhases.Rejected, RobotCommandStates.Rejected, "NO_GOAL")]
    [InlineData(CommandResultPhases.Terminal, RobotCommandStates.Unknown, RobotCommand.LegEndedReason)]
    public async Task Report_OnACancelByTarget_ClosesIt(string phase, string state, string reason)
    {
        var (goTo, _) = PoiCheck(running: true);
        goTo.Finish(RobotCommandStates.Failed, T0, "LEG_RESULT_TIMEOUT");
        var cancel = Queue(RobotCommand.CancelOf(goTo, T0, null));
        cancel.Deliver(stream, T0);

        var ack = await fleet.ReportAsync(new("robot-01", cancel.Id, null, stream, phase,
            phase == CommandResultPhases.Terminal ? RobotCommandStates.Cancelled : null,
            phase == CommandResultPhases.Rejected ? "NO_GOAL" : null, T0));

        Assert.Equal((true, false, state), Ack(ack));
        Assert.Equal((state, reason, false), (cancel.State, cancel.ReasonCode, cancel.IsOpen));
        Assert.Empty(fleet.Audits);
    }

    /// <summary>ADR-0042: a Tour's Cancel is accepted or refused; its end is the GoTo's own terminal result.</summary>
    [Fact]
    public async Task Report_ATourCancel_HasNoTerminalResult()
    {
        var tour = new Tour { Id = Guid.NewGuid() };
        var goTo = RobotCommand.GoTo(robot.Id, tour.Id, Guid.NewGuid(), RobotLegKinds.ToPoi, null, "campus-v1", "map", 1, 2, 0, T0, T0.AddSeconds(30), null);
        var cancel = RobotCommand.CancelOf(goTo, T0, null);
        cancel.Deliver(stream, T0);
        var onTour = new FleetCommandHarness(robot, clock)
        {
            Commands = new(goTo, cancel), Tours = Stub.Empty<ITourManagementRepository>(),
            Registrations = Stub.Of<IRegistrationRepository>((method, _) => method.Name == nameof(IRegistrationRepository.LockTourAsync)
                ? Task.FromResult<Tour?>(tour) : throw new NotSupportedException(method.Name))
        };

        var refused = await Assert.ThrowsAsync<ConflictException>(() =>
            onTour.ReportAsync(Terminal(cancel, RobotCommandStates.Cancelled) with { LegId = cancel.LegId }));
        Assert.Equal("RESULT_PHASE_NOT_ALLOWED", refused.Code);
        Assert.Equal((true, false, RobotCommandStates.Accepted), Ack(await onTour.ReportAsync(Accepted(cancel) with { LegId = cancel.LegId })));
    }

    // ---- Setup

    private RobotCommand Queue(RobotCommand command)
    {
        fleet.Commands.Add(command);
        return command;
    }

    private RobotCommand Delivered(RobotCommand command)
    {
        Queue(command).Deliver(stream, T0);
        return command;
    }

    private RobotCommand Nav(string kind) => kind switch
    {
        RobotCommandKinds.StartNav => RobotCommand.StartNav(robot.Id, T0, null),
        RobotCommandKinds.StopNav => RobotCommand.StopNav(robot.Id, T0, null),
        _ => RobotCommand.SetInitialPose(robot.Id, "campus-v1", "map", 1, 2, 0, T0, null)
    };

    private RobotCommand LoadMap() =>
        RobotCommand.LoadMap(robot.Id, MapId, "campus-v1", "map", Enumerable.Repeat((byte)0xAA, 32).ToArray(), T0, null);

    /// <summary>A POI check at (1, 2, 0°): its GoTo is pending and the run queued, or both already on the robot.</summary>
    private (RobotCommand GoTo, PoiCheckRun Run) PoiCheck(bool running = false)
    {
        var goTo = Queue(RobotCommand.RunGoTo(RobotCommandPurposes.PoiCheck, robot.Id, "campus-v1", "map", 1, 2, 0, T0, T0.AddSeconds(30), null));
        if (running) goTo.Deliver(stream, T0);
        var run = new PoiCheckRun
        {
            Id = Guid.NewGuid(), PoiRevisionId = Guid.NewGuid(), ProposalId = Guid.NewGuid(), MapVersionId = MapId, PhysicalRobotId = robot.Id,
            RobotCommandId = goTo.Id, StartedAt = T0, Status = running ? PoiCheckRunStatuses.Running : PoiCheckRunStatuses.Queued
        };
        fleet.PoiRuns.Add(run);
        return (goTo, run);
    }

    private void Reset()
    {
        clock.Now = T0;
        fleet.Commands.Commands.Clear();
        fleet.PoiRuns.Clear();
        fleet.Audits.Clear();
        fleet.Notices.RunUpdates.Clear();
        HearRobot();
    }

    private void HearRobot(Guid? from = null, bool localized = true, string status = "IDLE") =>
        fleet.Telemetry.Hear(robot.RobotCode, from ?? stream, clock.Now, "campus-v1", localized, status);

    private ReportCommandResultCommand Accepted(RobotCommand command) =>
        new(robot.RobotCode, command.Id, null, stream, CommandResultPhases.Accepted, null, null, T0);

    private ReportCommandResultCommand Rejected(RobotCommand command, string? reason) =>
        new(robot.RobotCode, command.Id, null, stream, CommandResultPhases.Rejected, null, reason, T0);

    private ReportCommandResultCommand Terminal(RobotCommand command, string outcome, string? reason = null) =>
        new(robot.RobotCode, command.Id, null, stream, CommandResultPhases.Terminal, outcome, reason, T0);

    private static MapLoadResultPayload NavPayload(bool? navActive, string? logTail = null) => new(null, null, null, null, null, navActive, logTail);

    private static (bool, bool, string) Ack(CommandResultAck ack) => (ack.Accepted, ack.Duplicate, ack.CommandState);

    private async Task AssertConflict(string code, ReportCommandResultCommand result) =>
        Assert.Equal(code, (await Assert.ThrowsAsync<ConflictException>(() => fleet.ReportAsync(result))).Code);

    private void AssertAudit(PoiCheckRun run, string action, string resultCode)
    {
        var audit = Assert.Single(fleet.Audits);
        Assert.Equal((action, resultCode, "PoiCheckRun", run.Id.ToString("D"), (Guid?)robot.Id, clock.Now, (Guid?)null),
            (audit.Action, audit.ResultCode, audit.EntityType, audit.EntityId, audit.RobotId, audit.OccurredAt, audit.ActorUserId));
    }

    private void AssertTimedOut(PoiCheckRun run, string reason)
    {
        Assert.Equal((PoiCheckRunStatuses.TimedOut, "FAIL", reason, "Quá thời gian thực hiện lệnh kiểm tra POI.", (DateTimeOffset?)clock.Now),
            (run.Status, run.Result, run.FailureCode, run.FailureMessage, run.FinishedAt));
        AssertAudit(run, "POI_CHECK_RUN_TIMED_OUT", reason);
        Assert.Equal((run.Id, PoiCheckRunStatuses.TimedOut, "FAIL"), Assert.Single(fleet.Notices.RunUpdates));
    }
}
