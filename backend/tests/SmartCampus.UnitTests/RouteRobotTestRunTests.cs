using System.Reflection;
using SmartCampus.Application.Common.Abstractions.Notifications;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Routes.Commands.CancelRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Commands.StartRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteLegEvidence;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionRobotTestRuns;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0098: the route test run by the real robot, its legs, its 409 codes and the cumulative leg evidence.</summary>
public sealed class RouteRobotTestRunTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 10, 9, 0, 0, TimeSpan.Zero);
    private static readonly FleetCommandSettings Settings = new();

    [Fact]
    public void ArrivalTolerance_DefaultsTo07Metres_SharedByPoiCheckAndRouteTest_HeadingOnlyRecorded()
    {
        Assert.Equal(0.7, Settings.ArrivalToleranceMeters);
        Assert.Equal(180.0, Settings.ArrivalToleranceDegrees);
        var mapId = Guid.NewGuid();
        Assert.True(PoiArrivalEvaluator.Evaluate(mapId, 0, 0, 0, 0.69, 0, 170, "map", mapId, Settings).IsWithinTolerance);
        var deviated = PoiArrivalEvaluator.Evaluate(mapId, 0, 0, 0, 0.71, 0, 0, "map", mapId, Settings);
        Assert.False(deviated.IsWithinTolerance);
        Assert.True(deviated.IsMapMatch);
    }

    [Fact]
    public void LegPlan_StartsWithTheApproachToS_VisitsEveryStopInDefaultOrder_AndReturnsToS()
    {
        var w = new World();
        // Stored out of order: the plan follows StopOrder.
        var plan = RouteRobotTestLegPlan.For(w.Revision, [w.Stops[1], w.Stops[0]]);

        Assert.Equal(4, plan.Count);
        Assert.Equal(("CURRENT", "S", true), (plan[0].FromNode, plan[0].ToNode, plan[0].IsApproach));
        Assert.Equal((w.Revision.StartX, w.Revision.StartY, w.Revision.StartYaw), (plan[0].X, plan[0].Y, plan[0].Yaw));
        Assert.Equal(("S", Node(w.Stops[0])), (plan[1].FromNode, plan[1].ToNode));
        Assert.Equal((w.Stops[0].X, w.Stops[0].Y, w.Stops[0].Yaw), (plan[1].X, plan[1].Y, plan[1].Yaw));
        Assert.Equal((Node(w.Stops[0]), Node(w.Stops[1])), (plan[2].FromNode, plan[2].ToNode));
        // LAST_POI still returns to S (team lead 10/12); S is the revision's start pose.
        Assert.Equal("LAST_POI", w.Revision.EndMode);
        Assert.Equal((Node(w.Stops[1]), "S", w.Revision.StartX, w.Revision.StartY), (plan[3].FromNode, plan[3].ToNode, plan[3].X, plan[3].Y));
        Assert.Equal([0, 1, 2, 3], plan.Select(leg => leg.LegIndex));
        Assert.Equal(3, RouteRobotTestLegPlan.RouteLegs(w.Revision, w.Stops).Count);
        Assert.Equal(w.Stops[0].PoiProposalRevisionId.ToString("D"), Node(w.Stops[0]));
    }

    [Fact]
    public async Task Start_RefusesWithEach409Code_ThenQueuesTheApproachGoTo()
    {
        var w = new World();

        // ROUTE_ALREADY_PASSED: the revision already has a PASS.
        w.RouteRuns.Add(w.ManualRun("PASS"));
        Assert.Equal("ROUTE_ALREADY_PASSED", (await Refused(w)).Code);
        w.RouteRuns.Clear();
        // A last result FAIL may run again; here it is refused only later, for the POI.
        w.RouteRuns.Add(w.ManualRun("FAIL"));

        // POI_NOT_VERIFIED, naming the POI in errors.blockers.
        w.EffectivePass.Remove(w.Stops[1].PoiProposalRevisionId);
        var notVerified = await Refused(w);
        Assert.Equal("POI_NOT_VERIFIED", notVerified.Code);
        Assert.Equal(["Phòng lab"], notVerified.Blockers!.Select(blocker => blocker.Message));
        Assert.Contains("Phòng lab", notVerified.Message);
        var preview = await w.ListHandler().Handle(new ListRouteRevisionRobotTestRunsQuery(w.Revision.Id), CancellationToken.None);
        Assert.False(preview.CanStart);
        Assert.Equal("POI_NOT_VERIFIED", preview.BlockerCode);
        Assert.Equal(w.Stops[1].PoiProposalRevisionId, Assert.Single(preview.UnverifiedPois).PoiRevisionId);
        w.EffectivePass.Add(w.Stops[1].PoiProposalRevisionId);

        // NO_READY_ROBOT: the robot has no passing deployment check on the route's map (EvaluateForRoute).
        var deployment = w.Deployment;
        w.Deployment = null;
        Assert.Equal("NO_READY_ROBOT", (await Refused(w)).Code);
        w.Deployment = deployment;

        // NAV_OFF
        w.Robot.NavActive = false;
        Assert.Equal("NAV_OFF", (await Refused(w)).Code);
        w.Robot.NavActive = true;

        // ROBOT_HELD_FOR_TOUR: in a Tour, or reserved for one whose hold overlaps the run.
        w.Robot.CurrentTourId = Guid.NewGuid();
        Assert.Equal("ROBOT_HELD_FOR_TOUR", (await Refused(w)).Code);
        w.Robot.CurrentTourId = null;
        w.Reservations.Add(new TourReservationHold("Tour sáng", Now.AddMinutes(-10), Now.AddHours(2)));
        var held = await Refused(w);
        Assert.Equal("ROBOT_HELD_FOR_TOUR", held.Code);
        Assert.Contains("Tour sáng", held.Message);
        w.Reservations.Clear();

        // ROBOT_BUSY: a POI check or another route test run is open; the POI check's message.
        w.OpenPoiCheck = true;
        var busy = await Refused(w);
        Assert.Equal("ROBOT_BUSY", busy.Code);
        Assert.Equal(RobotRunEligibility.BusyMessage("Khu A", 2), busy.Message);
        w.OpenPoiCheck = false;
        w.Runs.Runs.Add(new RouteRobotTestRun { Id = Guid.NewGuid(), RobotId = w.Robot.Id, Status = RouteRobotTestRunStatuses.Running });
        Assert.Equal("ROBOT_BUSY", (await Refused(w)).Code);
        w.Runs.Runs.Clear();

        // Started: Queued, four legs, the first GoTo ROUTE_TEST to S.
        var view = await w.StartHandler().Handle(new StartRouteRobotTestRunCommand(w.Revision.Id, w.TechnicalId), CancellationToken.None);
        Assert.Equal((RouteRobotTestRunStatuses.Queued, 0, 4), (view.Status, view.CurrentLegIndex, view.LegCount));
        Assert.True(view.Legs[0].IsApproach);
        Assert.Equal(("Vị trí hiện tại của robot", "Điểm bắt đầu", "Thư viện"), (view.Legs[0].FromName, view.Legs[0].ToName, view.Legs[1].ToName));
        Assert.All(view.Legs, leg => Assert.Equal(RouteRobotTestLegStatuses.Pending, leg.Status));
        var goTo = Assert.Single(w.Runs.Commands);
        Assert.Equal((RobotCommandPurposes.RouteTest, RobotCommandKinds.GoTo, RobotCommandStates.Pending), (goTo.Purpose, goTo.Kind, goTo.State));
        Assert.Equal((w.Revision.StartX, w.Revision.StartY, w.Revision.StartYaw), (goTo.X!.Value, goTo.Y!.Value, goTo.Yaw!.Value));
        Assert.Null(goTo.LegId);
        var run = Assert.Single(w.Runs.Runs);
        Assert.Equal(goTo.Id, run.RouteRobotTestLegs.Single(leg => leg.LegIndex == 0).RobotCommandId);
        Assert.Contains(w.Notifier.Updates, update => update.RunId == run.Id && update.Status == RouteRobotTestRunStatuses.Queued);
        Assert.Contains(w.Runs.Audits, audit => audit.Action == "ROUTE_TEST_RUN_STARTED");
    }

    [Fact]
    public async Task Run_ArrivesLegByLeg_ThenWritesTheRoutePassAsRobotRun()
    {
        var w = new World();
        var run = await w.Start();
        var progress = w.Progress();

        for (var index = 0; index < 4; index++)
        {
            var goTo = w.OpenGoTo();
            var leg = run.RouteRobotTestLegs.Single(item => item.RobotCommandId == goTo.Id);
            Assert.Equal(index, leg.LegIndex);
            Assert.Equal(index, run.CurrentLegIndex);
            Assert.Equal((leg.TargetX, leg.TargetY), (goTo.X!.Value, goTo.Y!.Value));
            await w.Arrive(progress, goTo, (double)leg.TargetX + 0.1, (double)leg.TargetY);
        }

        Assert.Equal(RouteRobotTestRunStatuses.Passed, run.Status);
        Assert.All(run.RouteRobotTestLegs, leg => Assert.Equal(RouteRobotTestLegStatuses.Arrived, leg.Status));
        Assert.Equal(4, w.Runs.Commands.Count(command => command.Purpose == RobotCommandPurposes.RouteTest && command.Kind == RobotCommandKinds.GoTo));
        Assert.True(w.Runs.Flushes >= 3, "each next GoTo is inserted after the arrived one is written closed");

        var pass = Assert.Single(w.AddedRouteRuns);
        Assert.Equal(pass.Id, run.RouteTestRunId);
        Assert.Equal("PASS", pass.ResultCode);
        Assert.Equal(RouteVerificationMethods.RobotRun, pass.VerificationMethod);
        Assert.Equal((w.TechnicalId, w.TechnicalId), (pass.CheckedByUserId, pass.ParticipatingStaffUserId));
        Assert.Equal(w.Deployment!.Id, pass.MapDeploymentCheckId);
        Assert.True(pass.AllStopsReached && pass.SafelyStopped && pass.LocalizationPassed);
        Assert.Null(pass.EvidencePhotoUrlsJson);
        Assert.Equal(run.Id, pass.RequestId);
        Assert.Contains("đi trọn tuyến theo thứ tự mặc định; lệch lớn nhất 0,10 m", pass.EvidenceNote);
        Assert.Equal(RouteMeasurementBasis.TotalWithDwell, pass.MeasurementBasis);
        Assert.Contains(w.Notifier.Updates, update => update.Status == RouteRobotTestRunStatuses.Passed);
        Assert.Equal(0, w.StaffNotices.Count);
        // Evidence for the three route legs, not the approach.
        Assert.Equal(3, w.Runs.Evidence.Count);
        Assert.All(w.Runs.Evidence, row => Assert.True(row.Within && row.RouteRobotTestRunId == run.Id && row.TourId is null));
        Assert.DoesNotContain(w.Runs.Evidence, row => row.FromNode == RouteLegNodes.Current);
    }

    // 18/12/2026 rule: a light error (deviation past the threshold, or FAILED from Nav2) fails that leg only and the robot drives
    // on to the next leg from where it stands; a heavy one (timeout, lost link, cancel, e-stop) stops the run Aborted. The four
    // legs of the World are 1 CURRENT->S, 2 S->Thư viện, 3 Thư viện->Phòng lab, 4 Phòng lab->S (LegIndex 0..3).

    [Fact]
    public async Task LegTwoDeviated_LegsThreeAndFourStillRun_TheRunFails_WithOneFailedStop()
    {
        var w = new World();
        var run = await w.Start();
        var progress = w.Progress();
        await w.ArriveOnTarget(progress);   // 1: CURRENT -> S
        var goTo = w.OpenGoTo();            // 2: S -> Thư viện, arrives 0.85 m off
        var leg = run.RouteRobotTestLegs.Single(item => item.RobotCommandId == goTo.Id);
        await w.Arrive(progress, goTo, (double)leg.TargetX + 0.85, (double)leg.TargetY);

        // The run goes on to leg 3 with that leg's own target, not corrected by the deviation.
        Assert.True(RouteRobotTestRunStatuses.IsOpen(run.Status));
        var third = w.OpenGoTo();
        var thirdLeg = run.RouteRobotTestLegs.Single(item => item.LegIndex == 2);
        Assert.Equal((2, third.Id), (run.CurrentLegIndex, thirdLeg.RobotCommandId!.Value));
        Assert.Equal((thirdLeg.TargetX, thirdLeg.TargetY), (third.X!.Value, third.Y!.Value));
        Assert.Equal((w.Stops[1].X, w.Stops[1].Y), (third.X!.Value, third.Y!.Value));
        await w.ArriveOnTarget(progress);   // 3: Thư viện -> Phòng lab
        await w.ArriveOnTarget(progress);   // 4: Phòng lab -> S

        Assert.Equal(RouteRobotTestRunStatuses.Failed, run.Status);
        Assert.Equal(RouteRobotTestProgress.LegsFailedCode, run.FailureCode);
        Assert.Equal("Tuyến chưa đạt · 1 điểm lỗi.", run.FailureMessage);
        Assert.Null(run.AbortReason);
        Assert.Equal([RouteRobotTestLegStatuses.Arrived, RouteRobotTestLegStatuses.Deviated, RouteRobotTestLegStatuses.Arrived,
            RouteRobotTestLegStatuses.Arrived], run.RouteRobotTestLegs.OrderBy(item => item.LegIndex).Select(item => item.Status));
        Assert.Equal((0.85, "DEVIATED"), (Math.Round(leg.DistanceErrorM!.Value, 6), leg.FailureCode));
        Assert.Empty(w.AddedRouteRuns);
        Assert.Null(w.Runs.Commands.SingleOrDefault(command => command.IsOpen && command.Kind == RobotCommandKinds.GoTo));
        // Every route leg driven is evidence, the deviated one outside the threshold.
        Assert.Equal([false, true, true], w.Runs.Evidence.Select(row => row.Within));
        Assert.Contains(w.Runs.Audits, audit => audit.Action == "ROUTE_TEST_RUN_LEG_FAILED" && audit.ResultCode == "DEVIATED");
        Assert.Contains(w.Notifier.Updates, update => update.Status == RouteRobotTestRunStatuses.Failed);
        // The run with failed points is Staff's news: the bells are told once, when it ends.
        Assert.Equal(1, w.StaffNotices.Count);

        var view = Assert.Single((await w.ListHandler().Handle(new ListRouteRevisionRobotTestRunsQuery(w.Revision.Id), CancellationToken.None)).Runs);
        var stop = Assert.Single(view.FailedStops);
        Assert.Equal((1, "Thư viện", "Điểm bắt đầu", "DEVIATED"), (stop.LegIndex, stop.PoiName, stop.FromPoiName, stop.Reason));
        Assert.Equal(0.85, stop.OffsetM!.Value, 6);
        Assert.Equal((w.Stops[0].PoiProposalRevisionId, w.ProposalOf(w.Stops[0])), (stop.PoiRevisionId!.Value, stop.ProposalId!.Value));
        Assert.Equal("DEVIATED", view.Legs[1].FailureCode);
    }

    [Fact]
    public async Task LegTwoFailedByNav2_LegsThreeAndFourStillRun_TheRunFails_WithOneFailedStop()
    {
        var w = new World();
        var run = await w.Start();
        var progress = w.Progress();
        await w.ArriveOnTarget(progress);
        await w.Fail(progress, w.OpenGoTo(), "NAV2_ABORTED");

        Assert.Equal((true, 2), (RouteRobotTestRunStatuses.IsOpen(run.Status), run.CurrentLegIndex));
        await w.ArriveOnTarget(progress);
        await w.ArriveOnTarget(progress);

        Assert.Equal((RouteRobotTestRunStatuses.Failed, RouteRobotTestProgress.LegsFailedCode), (run.Status, run.FailureCode));
        var legs = run.RouteRobotTestLegs.OrderBy(item => item.LegIndex).ToArray();
        Assert.Equal([RouteRobotTestLegStatuses.Arrived, RouteRobotTestLegStatuses.Failed, RouteRobotTestLegStatuses.Arrived,
            RouteRobotTestLegStatuses.Arrived], legs.Select(item => item.Status));
        Assert.Equal("NAV2_ABORTED", legs[1].FailureCode);
        // Nav2 did not get there: no pose, so no evidence for that leg.
        Assert.Equal(2, w.Runs.Evidence.Count);
        Assert.Empty(w.AddedRouteRuns);
        var stop = Assert.Single(RouteRobotTestRunMapper.ToView(run, w.Stops).FailedStops);
        Assert.Equal(("Thư viện", "NAV2_ABORTED", (double?)null), (stop.PoiName, stop.Reason, stop.OffsetM));
    }

    [Fact]
    public async Task LegTwoTimedOut_AbortsTheRun_LaterLegsStayPending_AndCancelsTheGoTo()
    {
        var w = new World();
        var run = await w.Start();
        var progress = w.Progress();
        await w.ArriveOnTarget(progress);
        var late = w.OpenGoTo();
        late.Deliver(Guid.NewGuid(), Now);
        late.Accept(Now);
        await progress.TimeOutAsync(late, new RobotCommandTimeout(RobotCommandStates.Unknown, "LEG_RESULT_TIMEOUT"), Now, CancellationToken.None);

        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.Timeout, "LEG_RESULT_TIMEOUT"),
            (run.Status, run.AbortReason, run.FailureCode));
        Assert.StartsWith("Quá thời gian chờ robot ở chặng 1", run.FailureMessage);
        Assert.Equal([RouteRobotTestLegStatuses.Arrived, RouteRobotTestLegStatuses.Failed, RouteRobotTestLegStatuses.Pending,
            RouteRobotTestLegStatuses.Pending], run.RouteRobotTestLegs.OrderBy(item => item.LegIndex).Select(item => item.Status));
        Assert.Equal("LEG_RESULT_TIMEOUT", run.RouteRobotTestLegs.Single(item => item.LegIndex == 1).FailureCode);
        Assert.Equal(RobotCommandStates.Failed, late.State);
        var cancel = Assert.Single(w.Runs.Commands, command => command.Kind == RobotCommandKinds.Cancel);
        Assert.Equal((RobotCommandPurposes.RouteTest, (Guid?)late.Id), (cancel.Purpose, cancel.TargetCommandId));
        Assert.Null(w.Runs.Commands.SingleOrDefault(command => command.IsOpen && command.Kind == RobotCommandKinds.GoTo));
        Assert.Contains(w.Runs.Audits, audit => audit.Action == "ROUTE_TEST_RUN_ABORTED");
        // The leg the run stopped on is the stop reason, not a failed point.
        var view = RouteRobotTestRunMapper.ToView(run, w.Stops);
        Assert.Empty(view.FailedStops);
        Assert.Equal(RouteRobotTestAbortReasons.Timeout, view.AbortReason);
    }

    [Fact]
    public async Task EStop_AbortsTheRun_WithReasonEStop_AfterEarlierLightErrors()
    {
        var w = new World();
        var run = await w.Start();
        var progress = w.Progress();
        await w.Fail(progress, w.OpenGoTo(), "NAV2_ABORTED");   // 1: light, goes on
        await w.Fail(progress, w.OpenGoTo(), "ESTOP_TRIGGERED"); // 2: heavy, stops

        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.EStop, "ESTOP_TRIGGERED"),
            (run.Status, run.AbortReason, run.FailureCode));
        Assert.StartsWith("Robot dừng khẩn cấp", run.FailureMessage);
        // A run stopped by a heavy error is Technical's matter, not a bell for Staff.
        Assert.Equal(0, w.StaffNotices.Count);
        Assert.Equal([RouteRobotTestLegStatuses.Failed, RouteRobotTestLegStatuses.Failed, RouteRobotTestLegStatuses.Pending,
            RouteRobotTestLegStatuses.Pending], run.RouteRobotTestLegs.OrderBy(item => item.LegIndex).Select(item => item.Status));
        Assert.Equal(0, Assert.Single(RouteRobotTestRunMapper.ToView(run, w.Stops).FailedStops).LegIndex);

        // A GoTo REJECTED because the e-stop is engaged is the same heavy stop.
        var rejected = new World();
        var rejectedRun = await rejected.Start();
        var goTo = rejected.OpenGoTo();
        goTo.Deliver(Guid.NewGuid(), Now);
        goTo.Reject(Now, "ESTOP_ENGAGED");
        await rejected.Progress().OnGoToFinishedAsync(goTo, null, Now, CancellationToken.None);
        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.EStop), (rejectedRun.Status, rejectedRun.AbortReason));
    }

    [Fact]
    public async Task ASilentRobotOrANewStream_AbortsTheRun_Disconnected()
    {
        var w = new World();
        var goTo = await StartedAndDelivered(w);
        // No poll for 30 s while the leg is delivered: lost connection. Less, or no poll known (API restarted), proves nothing.
        Assert.Null(RouteRobotTestProgress.Disconnected(goTo, Now.AddSeconds(-29), Now));
        Assert.Null(RouteRobotTestProgress.Disconnected(goTo, null, Now));
        var silent = RouteRobotTestProgress.Disconnected(goTo, Now.AddSeconds(-31), Now);
        Assert.Equal((RobotCommandStates.Failed, RouteRobotTestProgress.DisconnectedCode), (silent!.State, silent.Reason));
        await w.Progress().TimeOutAsync(goTo, silent, Now, CancellationToken.None);
        var run = w.Runs.Runs.Single();
        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.Disconnected), (run.Status, run.AbortReason));
        Assert.StartsWith("Mất kết nối với robot", run.FailureMessage);

        var restarted = new World();
        var streamGoTo = await StartedAndDelivered(restarted);
        await restarted.Progress().TimeOutAsync(streamGoTo, new RobotCommandTimeout(RobotCommandStates.Failed, RobotCommandTimeouts.StreamChanged), Now,
            CancellationToken.None);
        Assert.Equal(RouteRobotTestAbortReasons.Disconnected, restarted.Runs.Runs.Single().AbortReason);

        // The robot's own local link loss is the same heavy stop.
        var lost = new World();
        var lostRun = await lost.Start();
        await lost.Fail(lost.Progress(), lost.OpenGoTo(), "LOCAL_LINK_LOSS");
        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.Disconnected), (lostRun.Status, lostRun.AbortReason));
    }

    [Fact]
    public async Task DeviationOnTheApproach_IsALightError_TheRunGoesOnAndFails()
    {
        var w = new World();
        var run = await w.Start();
        var progress = w.Progress();
        var goTo = w.OpenGoTo();
        await w.Arrive(progress, goTo, (double)w.Revision.StartX + 1.0, (double)w.Revision.StartY);
        Assert.Equal((true, 1), (RouteRobotTestRunStatuses.IsOpen(run.Status), run.CurrentLegIndex));
        Assert.Equal(RouteRobotTestLegStatuses.Deviated, run.RouteRobotTestLegs.Single(leg => leg.LegIndex == 0).Status);
        Assert.Empty(w.Runs.Evidence);
        for (var index = 1; index < 4; index++) await w.ArriveOnTarget(progress);
        Assert.Equal((RouteRobotTestRunStatuses.Failed, "Tuyến chưa đạt · 1 điểm lỗi."), (run.Status, run.FailureMessage));
        Assert.Empty(w.AddedRouteRuns);
    }

    [Fact]
    public async Task MapMismatch_StillEndsTheRunFailedAtOnce()
    {
        // The robot is on another map: the next legs would be measured against the wrong map.
        var mismatch = new World();
        var mismatchRun = await mismatch.Start();
        var mismatchGoTo = mismatch.OpenGoTo();
        mismatchGoTo.Deliver(Guid.NewGuid(), Now);
        mismatchGoTo.Finish(RobotCommandStates.Arrived, Now, null);
        await mismatch.Progress().OnGoToFinishedAsync(mismatchGoTo,
            new CommandArrivedPose((double)mismatch.Revision.StartX, (double)mismatch.Revision.StartY, 0, "odom", mismatch.Map.Id), Now, CancellationToken.None);
        Assert.Equal(RouteRobotTestRunStatuses.Failed, mismatchRun.Status);
        Assert.Equal(PoiArrivalEvaluator.MapMismatchCode, mismatchRun.FailureCode);
        Assert.Null(mismatch.Runs.Commands.SingleOrDefault(command => command.IsOpen && command.Kind == RobotCommandKinds.GoTo));
    }

    [Fact]
    public async Task Cancel_AbortsAnOpenRun_WithACancelByTarget_AndRefusesAClosedOne()
    {
        var w = new World();
        var run = await w.Start();
        var goTo = w.OpenGoTo();
        goTo.Deliver(Guid.NewGuid(), Now);
        var handler = new CancelRouteRobotTestRunCommandHandler(w.Runs, w.RevisionRepository(), w.TourRepository(), new FixedClock(Now), w.Notifier);

        var cancelled = await handler.Handle(new CancelRouteRobotTestRunCommand(run.Id, w.TechnicalId), CancellationToken.None);
        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.Cancelled), (cancelled.Status, cancelled.AbortReason));
        Assert.Equal("CANCELLED_BY_STAFF", cancelled.FailureCode);
        Assert.Equal("CANCELLED_BY_STAFF", cancelled.Legs[0].FailureCode);
        Assert.Empty(cancelled.FailedStops);
        Assert.Contains(w.Runs.Commands, command => command.Kind == RobotCommandKinds.Cancel && command.TargetCommandId == goTo.Id &&
            command.Purpose == RobotCommandPurposes.RouteTest);
        Assert.Contains(w.Runs.Audits, audit => audit.Action == "ROUTE_TEST_RUN_CANCELLED" && audit.ActorUserId == w.TechnicalId);

        var again = await Assert.ThrowsAsync<ConflictException>(() =>
            handler.Handle(new CancelRouteRobotTestRunCommand(run.Id, w.TechnicalId), CancellationToken.None));
        Assert.Equal("RUN_NOT_ACTIVE", again.Code);
    }

    private static async Task<RobotCommand> StartedAndDelivered(World w)
    {
        await w.Start();
        var goTo = w.OpenGoTo();
        goTo.Deliver(Guid.NewGuid(), Now);
        goTo.Accept(Now);
        return goTo;
    }

    [Fact]
    public async Task ARobotRunPass_IsThePassOfAVotingRoute_WhileAnOldManualRunStillNeedsItsLegs()
    {
        var w = new World(voting: true);
        var handler = new GetRouteRevisionHandler(w.RevisionRepository(), TourShiftsFixture.Settings);

        // An old manual PASS without a driven order covers no leg (ADR-0065), as before.
        w.RouteRuns.Add(w.ManualRun("PASS"));
        var manual = await handler.Handle(new GetRouteRevisionQuery(w.Revision.RouteId, w.Revision.Id, false), CancellationToken.None);
        Assert.Equal(RouteLegCoverage.LegsIncomplete, manual.VerificationStatus);

        // A newer ROBOT_RUN PASS: no leg matrix.
        var robotRun = w.ManualRun("PASS", Now.AddMinutes(1));
        robotRun.VerificationMethod = RouteVerificationMethods.RobotRun;
        w.RouteRuns.Add(robotRun);
        var passed = await handler.Handle(new GetRouteRevisionQuery(w.Revision.RouteId, w.Revision.Id, false), CancellationToken.None);
        Assert.Equal(("PASS", (Guid?)robotRun.Id), (passed.VerificationStatus, passed.EffectiveTestRunId));
        Assert.Equal((4, 4, 0), (passed.LegCoverage!.RequiredCount, passed.LegCoverage.CoveredCount, passed.LegCoverage.MissingLegs.Count));
        Assert.Equal("ROUTE_ALREADY_PASSED", (await Refused(w)).Code);
    }

    [Fact]
    public async Task ANewRevision_OrAPoiThatMoved_IsNotPass()
    {
        var w = new World();
        var handler = new GetRouteRevisionHandler(w.RevisionRepository(), TourShiftsFixture.Settings);
        w.RouteRuns.Add(w.ManualRun("PASS"));
        Assert.Equal("PASS", (await handler.Handle(new GetRouteRevisionQuery(w.Revision.RouteId, w.Revision.Id, false), CancellationToken.None))
            .VerificationStatus);

        // A new revision with another order is another path (NavigationFingerprint and the stop fingerprints differ).
        var reordered = w.Revise(reverse: true);
        var newView = await handler.Handle(new GetRouteRevisionQuery(w.Revision.RouteId, reordered.Id, false), CancellationToken.None);
        Assert.Equal(RouteLegCoverage.NotTested, newView.VerificationStatus);

        // The POI of stop 2 gets a revision with other coordinates: "chờ kiểm" for the POI, not PASS for the route.
        w.MovePoi(w.Stops[1]);
        var moved = await handler.Handle(new GetRouteRevisionQuery(w.Revision.RouteId, w.Revision.Id, false), CancellationToken.None);
        Assert.Equal((RouteLegCoverage.NotTested, (Guid?)null), (moved.VerificationStatus, moved.EffectiveTestRunId));
        Assert.Contains($"POI_MOVED:{w.Stops[1].PoiProposalRevisionId:D}", moved.EligibilityIssues);
        var refused = await Refused(w);
        Assert.Equal("POI_NOT_VERIFIED", refused.Code);
        Assert.Equal(["Phòng lab"], refused.Blockers!.Select(blocker => blocker.Message));
    }

    [Fact]
    public async Task ATourGoToThatArrives_IsLegEvidence_CountedPerRevisionLeg()
    {
        var w = new World();
        var tour = new Tour { Id = Guid.NewGuid(), RouteRevisionId = w.Revision.Id, Name = "Tour", State = "RUNNING" };
        var recorder = new RobotLegEvidenceRecorder(w.Runs, w.RevisionRepository(), Settings);

        var first = TourGoTo(w, tour, w.Stops[0]);
        await recorder.RecordTourArrivalAsync(tour, first, new CommandArrivedPose(1.6, 1.5, 0, "map", w.Map.Id), Now, CancellationToken.None);
        var second = TourGoTo(w, tour, w.Stops[1]);
        await recorder.RecordTourArrivalAsync(tour, second, new CommandArrivedPose(4.5, 1.5, 0, "map", w.Map.Id), Now, CancellationToken.None);
        // Without arrivedPose there is nothing to measure: no row.
        await recorder.RecordTourArrivalAsync(tour, TourGoTo(w, tour, w.Stops[1]), null, Now, CancellationToken.None);

        Assert.Equal([("S", Node(w.Stops[0]), true), (Node(w.Stops[0]), Node(w.Stops[1]), false)],
            w.Runs.Evidence.Select(row => (row.FromNode, row.ToNode, row.Within)));
        Assert.All(w.Runs.Evidence, row => Assert.Equal((tour.Id, (Guid?)null, w.Map.Id), (row.TourId!.Value, row.RouteRobotTestRunId, row.MapVersionId)));

        var evidence = await new GetRouteLegEvidenceQueryHandler(w.RevisionRepository(), w.Runs)
            .Handle(new GetRouteLegEvidenceQuery(w.Revision.Id), CancellationToken.None);
        Assert.Equal([("S", Node(w.Stops[0]), 1, 1), (Node(w.Stops[0]), Node(w.Stops[1]), 1, 0), (Node(w.Stops[1]), "S", 0, 0)],
            evidence.Legs.Select(leg => (leg.FromNode, leg.ToNode, leg.TimesRun, leg.TimesWithin)));
        Assert.Equal(("Điểm bắt đầu", "Thư viện"), (evidence.Legs[0].FromName, evidence.Legs[0].ToName));
    }

    private static RobotCommand TourGoTo(World w, Tour tour, RouteRevisionStop stop)
    {
        var command = RobotCommand.GoTo(w.Robot.Id, tour.Id, Guid.NewGuid(), RobotLegKinds.ToPoi, stop.Id, w.Map.MapKey, w.Map.FrameId,
            stop.X, stop.Y, stop.Yaw, Now, Now.AddSeconds(30), null);
        command.Deliver(Guid.NewGuid(), Now);
        command.Finish(RobotCommandStates.Arrived, Now, null);
        w.Runs.Commands.Add(command);
        return command;
    }

    private static string Node(RouteRevisionStop stop) => RouteLegNodes.Poi(stop.PoiProposalRevisionId);

    private static Task<ConflictException> Refused(World w) => Assert.ThrowsAsync<ConflictException>(() =>
        w.StartHandler().Handle(new StartRouteRobotTestRunCommand(w.Revision.Id, w.TechnicalId), CancellationToken.None));

    /// <summary>A submitted two-stop route on map "Khu A v2" with one ready robot; every repository is in memory.</summary>
    private sealed class World
    {
        public Guid TechnicalId { get; } = Guid.NewGuid();
        public MapVersion Map { get; }
        public RouteRevision Revision { get; private set; }
        public List<RouteRevisionStop> Stops { get; }
        public Robot Robot { get; }
        public MapDeploymentCheck? Deployment { get; set; }
        public List<RouteTestRun> RouteRuns { get; } = [];
        public List<RouteTestRun> AddedRouteRuns { get; } = [];
        public HashSet<Guid> EffectivePass { get; } = [];
        public List<TourReservationHold> Reservations { get; } = [];
        public bool OpenPoiCheck { get; set; }
        public FakeRouteTests Runs { get; } = new();
        public FakeNotifier Notifier { get; } = new();
        public FakeStaffNotices StaffNotices { get; } = new();
        private readonly Route route;
        private readonly List<RouteRevision> revisions = [];
        private readonly Dictionary<Guid, List<RouteRevisionStop>> stopsByRevision = [];
        private readonly Dictionary<Guid, PoiProposalRevision> pois = [];
        private readonly Dictionary<Guid, PoiProposal> proposals = [];
        private readonly Dictionary<Guid, PoiProposalRevision> currentPois = [];

        public World(bool voting = false)
        {
            var sha = Enumerable.Repeat((byte)7, 32).ToArray();
            Map = new MapVersion
            {
                Id = Guid.NewGuid(), AreaKey = "khu-a", VersionNumber = 2, MapKey = "khu-a_v2", FrameId = "map", PackageSha256 = sha,
                AreaKeyNavigation = new MapArea { AreaKey = "khu-a", DisplayName = "Khu A" }
            };
            route = new Route { Id = Guid.NewGuid(), Name = "Tuyến A", MapKey = Map.MapKey, MapFrame = "map", EndMode = "LAST_POI",
                AuthoringMode = "VERSIONED", IsActive = true, CreatedAt = Now };
            Revision = new RouteRevision
            {
                Id = Guid.NewGuid(), RouteId = route.Id, RevisionNumber = 1, Name = "Tuyến A", MapVersionId = Map.Id, MapPackageSha256 = sha,
                StartX = 2.5m, StartY = 2.5m, StartYaw = 0m, EndMode = voting ? "POSE" : "LAST_POI",
                EndX = voting ? 2.5m : null, EndY = voting ? 2.5m : null, EndYaw = voting ? 0m : null,
                NavigationFingerprint = Enumerable.Repeat((byte)1, 32).ToArray(), RequestHash = new byte[32], CreatedAt = Now,
                ViewerChoosesNextStop = voting
            };
            Stops = [Stop(Revision, 1, "Thư viện", 1.5m, 1.5m), Stop(Revision, 2, "Phòng lab", 3.5m, 1.5m)];
            if (voting) Stops.Add(Stop(Revision, 3, "Hội trường", 3.5m, 3.5m));
            Revision.RouteRevisionStops = Stops;
            revisions.Add(Revision);
            stopsByRevision[Revision.Id] = Stops;
            Robot = new Robot
            {
                Id = Guid.NewGuid(), RobotCode = "amr_01", DisplayName = "AMR 01", SourceType = "PHYSICAL", FirstAcceptedSyncAt = Now.AddDays(-1),
                AssignedMapVersionId = Map.Id, MapAssignedAt = Now.AddHours(-2), NavActive = true,
                RobotMapLoad = new RobotMapLoad { LoadedMapVersionId = Map.Id }
            };
            Deployment = new MapDeploymentCheck
            {
                Id = Guid.NewGuid(), MapVersionId = Map.Id, RobotId = Robot.Id, PackageSha256 = sha, LocalizationPassed = true,
                DisplayPassed = true, EvidenceNote = "ok", RequestHash = new byte[32], CheckedAt = Now.AddHours(-1), MapVersion = Map
            };
        }

        private RouteRevisionStop Stop(RouteRevision revision, int order, string name, decimal x, decimal y)
        {
            var fingerprint = Enumerable.Repeat((byte)(10 + order), 32).ToArray();
            var proposal = new PoiProposal { Id = Guid.NewGuid(), CurrentRevision = 1 };
            var poi = new PoiProposalRevision { Id = Guid.NewGuid(), ProposalId = proposal.Id, RevisionNumber = 1, Name = name, MapVersionId = Map.Id,
                X = x, Y = y, Yaw = 0m, CameraPreset = "FRONT", NavigationFingerprint = fingerprint };
            proposals[proposal.Id] = proposal;
            pois[poi.Id] = poi;
            currentPois[proposal.Id] = poi;
            EffectivePass.Add(poi.Id);
            return new RouteRevisionStop
            {
                Id = Guid.NewGuid(), RouteRevisionId = revision.Id, PoiProposalRevisionId = poi.Id, SourcePoiVerificationRecordId = poi.Id,
                MapVersionId = Map.Id, PoiNavigationFingerprint = fingerprint, StopOrder = order, DwellSeconds = 30,
                HeadStepsJson = """[{"preset":"FRONT","holdSeconds":10}]""", Name = name, X = x, Y = y, Yaw = 0m, CameraPreset = "FRONT",
                NarrationRevisionId = Guid.NewGuid()
            };
        }

        /// <summary>A second revision of the route with the stops reversed (another path).</summary>
        public RouteRevision Revise(bool reverse)
        {
            var next = new RouteRevision
            {
                Id = Guid.NewGuid(), RouteId = route.Id, RevisionNumber = 2, Name = Revision.Name, MapVersionId = Map.Id,
                MapPackageSha256 = Revision.MapPackageSha256, StartX = Revision.StartX, StartY = Revision.StartY, StartYaw = Revision.StartYaw,
                EndMode = Revision.EndMode, NavigationFingerprint = Enumerable.Repeat((byte)2, 32).ToArray(), RequestHash = new byte[32],
                CreatedAt = Now
            };
            var ordered = reverse ? Stops.AsEnumerable().Reverse().ToArray() : Stops.ToArray();
            var copies = ordered.Select((stop, index) => new RouteRevisionStop
            {
                Id = Guid.NewGuid(), RouteRevisionId = next.Id, PoiProposalRevisionId = stop.PoiProposalRevisionId,
                SourcePoiVerificationRecordId = stop.SourcePoiVerificationRecordId, MapVersionId = Map.Id,
                PoiNavigationFingerprint = stop.PoiNavigationFingerprint, StopOrder = index + 1, DwellSeconds = stop.DwellSeconds,
                HeadStepsJson = stop.HeadStepsJson, Name = stop.Name, X = stop.X, Y = stop.Y, Yaw = stop.Yaw, CameraPreset = stop.CameraPreset,
                NarrationRevisionId = stop.NarrationRevisionId
            }).ToList();
            next.RouteRevisionStops = copies;
            revisions.Add(next);
            stopsByRevision[next.Id] = copies;
            return next;
        }

        /// <summary>The POI of <paramref name="stop"/> gets revision 2 with other coordinates (another navigation fingerprint).</summary>
        public void MovePoi(RouteRevisionStop stop)
        {
            var pinned = pois[stop.PoiProposalRevisionId];
            proposals[pinned.ProposalId].CurrentRevision = 2;
            currentPois[pinned.ProposalId] = new PoiProposalRevision { Id = Guid.NewGuid(), ProposalId = pinned.ProposalId, RevisionNumber = 2,
                Name = pinned.Name, MapVersionId = Map.Id, X = pinned.X + 1m, Y = pinned.Y, CameraPreset = "FRONT",
                NavigationFingerprint = Enumerable.Repeat((byte)99, 32).ToArray() };
        }

        public RouteTestRun ManualRun(string result, DateTimeOffset? at = null) => new()
        {
            Id = Guid.NewGuid(), RouteRevisionId = Revision.Id, RouteRevision = Revision, NavigationFingerprint = Revision.NavigationFingerprint,
            MapVersionId = Map.Id, MapDeploymentCheckId = Deployment?.Id ?? Guid.NewGuid(), MapPackageSha256 = Map.PackageSha256, RobotId = Robot.Id,
            CheckedByUserId = TechnicalId, ParticipatingStaffUserId = Guid.NewGuid(), ResultCode = result, AllStopsReached = result == "PASS",
            SafelyStopped = true, LocalizationPassed = true, MeasuredDurationSeconds = 60, FailureReason = result == "PASS" ? null : "Kẹt",
            EvidenceNote = "Ghi tay.", RequestHash = new byte[32], CheckedAt = at ?? Now.AddMinutes(-10),
            MeasurementBasis = RouteMeasurementBasis.TotalWithDwell
        };

        public StartRouteRobotTestRunCommandHandler StartHandler() =>
            new(RevisionRepository(), RobotRepository(), Runs, Settings, new FixedClock(Now), TourRepository(), null, Notifier);

        public ListRouteRevisionRobotTestRunsQueryHandler ListHandler() =>
            new(RevisionRepository(), RobotRepository(), Runs, Settings, new FixedClock(Now), TourRepository());

        public RouteRobotTestProgress Progress() => new(Runs, RevisionRepository(), Settings, Notifier, staffNotices: StaffNotices);

        public async Task<RouteRobotTestRun> Start()
        {
            await StartHandler().Handle(new StartRouteRobotTestRunCommand(Revision.Id, TechnicalId), CancellationToken.None);
            return Runs.Runs.Single();
        }

        public RobotCommand OpenGoTo() =>
            Runs.Commands.Single(command => command.IsOpen && command.Kind == RobotCommandKinds.GoTo && command.Purpose == RobotCommandPurposes.RouteTest);

        public async Task Arrive(RouteRobotTestProgress progress, RobotCommand goTo, double x, double y)
        {
            goTo.Deliver(Guid.NewGuid(), Now);
            goTo.Finish(RobotCommandStates.Arrived, Now, null);
            await progress.OnGoToFinishedAsync(goTo, new CommandArrivedPose(x, y, 30, "map", Map.Id), Now, CancellationToken.None);
        }

        /// <summary>The robot reports the GoTo FAILED with <paramref name="reason"/> (no pose).</summary>
        public async Task Fail(RouteRobotTestProgress progress, RobotCommand goTo, string reason)
        {
            goTo.Deliver(Guid.NewGuid(), Now);
            goTo.Finish(RobotCommandStates.Failed, Now, reason);
            await progress.OnGoToFinishedAsync(goTo, null, Now, CancellationToken.None);
        }

        public Guid ProposalOf(RouteRevisionStop stop) => pois[stop.PoiProposalRevisionId].ProposalId;

        public Task ArriveOnTarget(RouteRobotTestProgress progress)
        {
            var goTo = OpenGoTo();
            return Arrive(progress, goTo, (double)goTo.X!.Value, (double)goTo.Y!.Value);
        }

        public IRouteRevisionRepository RevisionRepository() => Proxy<IRouteRevisionRepository>((method, args) => method.Name switch
        {
            nameof(IRouteRevisionRepository.FindRouteAsync) => Task.FromResult<Route?>(route),
            nameof(IRouteRevisionRepository.FindRevisionAsync) => Task.FromResult(revisions.SingleOrDefault(item => item.Id == (Guid)args![0]!)),
            nameof(IRouteRevisionRepository.GetStopsAsync) => Task.FromResult<IReadOnlyList<RouteRevisionStop>>(
                stopsByRevision.TryGetValue((Guid)args![0]!, out var stops) ? stops.OrderBy(stop => stop.StopOrder).ToArray() : []),
            nameof(IRouteRevisionRepository.GetMapAsync) => Task.FromResult<MapVersion?>(Map),
            nameof(IRouteRevisionRepository.FindPoiRevisionAsync) => Task.FromResult(pois.GetValueOrDefault((Guid)args![0]!)),
            nameof(IRouteRevisionRepository.FindPoiVerificationAsync) => Task.FromResult<PoiVerificationRecord?>(
                new PoiVerificationRecord { Id = (Guid)args![0]!, ResultCode = "PASS", MapVersionId = Map.Id,
                    NavigationFingerprint = pois[(Guid)args![0]!].NavigationFingerprint, EvidenceNote = "ok", RequestHash = new byte[32],
                    VerificationMethod = PoiVerificationMethods.RobotRun }),
            nameof(IRouteRevisionRepository.GetEffectivePoiVerificationAsync) => Task.FromResult<PoiVerificationRecord?>(
                pois.Values.Any(poi => poi.ProposalId == (Guid)args![0]! && EffectivePass.Contains(poi.Id) &&
                    poi.NavigationFingerprint.SequenceEqual((byte[])args![1]!))
                    ? new PoiVerificationRecord { ResultCode = "PASS", EvidenceNote = "ok", RequestHash = new byte[32], NavigationFingerprint = (byte[])args![1]!,
                        VerificationMethod = PoiVerificationMethods.RobotRun }
                    : null),
            nameof(IRouteRevisionRepository.FindPoiProposalsAsync) => Task.FromResult<IReadOnlyList<PoiProposal>>(
                ((IReadOnlyCollection<Guid>)args![0]!).Where(proposals.ContainsKey).Select(id => proposals[id]).ToArray()),
            nameof(IRouteRevisionRepository.FindCurrentPoiRevisionsAsync) => Task.FromResult<IReadOnlyList<PoiProposalRevision>>(
                ((IReadOnlyCollection<Guid>)args![0]!).Where(currentPois.ContainsKey).Select(id => currentPois[id]).ToArray()),
            nameof(IRouteRevisionRepository.GetSubmissionsAsync) => Task.FromResult<IReadOnlyList<RouteRevisionSubmission>>([new()]),
            nameof(IRouteRevisionRepository.GetTestRunsForRouteAsync) => Task.FromResult<IReadOnlyList<RouteTestRun>>(
                RouteRuns.OrderBy(run => run.CheckedAt).ToArray()),
            nameof(IRouteRevisionRepository.GetRevisionsAsync) => Task.FromResult<IReadOnlyList<RouteRevision>>(revisions.ToArray()),
            nameof(IRouteRevisionRepository.GetLatestDeploymentForRobotAsync) => Task.FromResult(Deployment),
            nameof(IRouteRevisionRepository.GetRobotCodeAsync) => Task.FromResult<string?>(Robot.RobotCode),
            nameof(IRouteRevisionRepository.FindPhysicalRobotAsync) => Task.FromResult<Robot?>(Robot),
            nameof(IRouteRevisionRepository.FindUserAsync) => Task.FromResult<User?>(new User { Id = (Guid)args![0]!, FullName = "Kỹ thuật viên",
                Username = "tech", NormalizedUsername = "TECH", PasswordHash = "x" }),
            nameof(IRouteRevisionRepository.Add) when args![0] is RouteTestRun added => Record(added),
            _ => Empty(method.ReturnType)
        });

        private object? Record(RouteTestRun run)
        {
            AddedRouteRuns.Add(run);
            return null;
        }

        public IPoiCheckRunRepository RobotRepository() => Proxy<IPoiCheckRunRepository>((method, args) => method.Name switch
        {
            nameof(IPoiCheckRunRepository.ListPhysicalRobotsWithNavStateAsync) => Task.FromResult<IReadOnlyList<Robot>>([Robot]),
            nameof(IPoiCheckRunRepository.LockPhysicalRobotAsync) => Task.FromResult<Robot?>((Guid)args![0]! == Robot.Id ? Robot : null),
            nameof(IPoiCheckRunRepository.HasActiveMappingSessionAsync) => Task.FromResult(false),
            nameof(IPoiCheckRunRepository.HasOpenPrimaryCommandAsync) => Task.FromResult(false),
            nameof(IPoiCheckRunRepository.HasOpenPoiCheckRunAsync) => Task.FromResult(OpenPoiCheck),
            _ => Empty(method.ReturnType)
        });

        public ITourManagementRepository TourRepository() => Proxy<ITourManagementRepository>((method, args) => method.Name switch
        {
            nameof(ITourManagementRepository.GetActiveReservationsAsync) => Task.FromResult<IReadOnlyList<TourReservationHold>>(
                Reservations.Where(hold => hold.StartsAt < (DateTimeOffset)args![2]! && hold.EndsAt > (DateTimeOffset)args![1]!).ToArray()),
            nameof(ITourManagementRepository.LockCommandAsync) => Task.FromResult(Runs.Commands.SingleOrDefault(command => command.Id == (Guid)args![0]!)),
            nameof(ITourManagementRepository.FindCommandAsync) => Task.FromResult(Runs.Commands.SingleOrDefault(command => command.Id == (Guid)args![0]!)),
            _ => Empty(method.ReturnType)
        });
    }

    private sealed class FakeRouteTests : IRouteRobotTestRepository
    {
        public List<RouteRobotTestRun> Runs { get; } = [];
        public List<RobotCommand> Commands { get; } = [];
        public List<RobotLegEvidence> Evidence { get; } = [];
        public List<AuditLog> Audits { get; } = [];
        public int Flushes { get; private set; }

        public Task<bool> HasOpenRunForRobotAsync(Guid robotId, CancellationToken ct) =>
            Task.FromResult(Runs.Any(run => run.RobotId == robotId && RouteRobotTestRunStatuses.IsOpen(run.Status)));
        public Task<RouteRobotTestRun?> FindRunAsync(Guid runId, CancellationToken ct) => Task.FromResult(Runs.SingleOrDefault(run => run.Id == runId));
        public Task<RouteRobotTestRun?> LockRunAsync(Guid runId, CancellationToken ct) => FindRunAsync(runId, ct);
        public Task<RouteRobotTestRun?> LockRunByCommandIdAsync(Guid commandId, CancellationToken ct) =>
            Task.FromResult(Runs.SingleOrDefault(run => run.RouteRobotTestLegs.Any(leg => leg.RobotCommandId == commandId)));
        public Task<IReadOnlyList<RouteRobotTestRun>> ListRunsForRevisionAsync(Guid routeRevisionId, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<RouteRobotTestRun>>(Runs.Where(run => run.RouteRevisionId == routeRevisionId).OrderByDescending(run => run.StartedAt).ToArray());
        public Task<RobotCommand?> FindOpenGoToAsync(Guid robotId, CancellationToken ct) => Task.FromResult(Commands.SingleOrDefault(command =>
            command.RobotId == robotId && command.Purpose == RobotCommandPurposes.RouteTest && command.Kind == RobotCommandKinds.GoTo && command.IsOpen));
        public Task<RobotCommand?> LockOpenGoToAsync(Guid robotId, CancellationToken ct) => FindOpenGoToAsync(robotId, ct);
        public Task<RobotCommand?> FindOpenCancelForRobotAsync(Guid robotId, CancellationToken ct) => Task.FromResult(Commands.FirstOrDefault(command =>
            command.RobotId == robotId && command.Purpose == RobotCommandPurposes.RouteTest && command.Kind == RobotCommandKinds.Cancel && command.IsOpen));
        public Task<RobotCommand?> LockOpenCancelForRobotAsync(Guid robotId, CancellationToken ct) => FindOpenCancelForRobotAsync(robotId, ct);
        public Task<RobotCommand?> LockOpenCancelAsync(Guid goToCommandId, CancellationToken ct) => Task.FromResult(Commands.SingleOrDefault(command =>
            command.TargetCommandId == goToCommandId && command.Kind == RobotCommandKinds.Cancel && command.IsOpen));
        public Task<Guid?> FindLastArrivedTourStopAsync(Guid tourId, Guid exceptCommandId, CancellationToken ct) => Task.FromResult(Commands
            .Where(command => command.TourId == tourId && command.Id != exceptCommandId && command.State == RobotCommandStates.Arrived &&
                command.RouteRevisionStopId != null)
            .Select(command => command.RouteRevisionStopId).LastOrDefault());
        public Task<IReadOnlyList<RobotLegEvidenceCount>> CountLegEvidenceAsync(Guid mapVersionId, IReadOnlyCollection<string> nodes, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<RobotLegEvidenceCount>>(Evidence
                .Where(row => row.MapVersionId == mapVersionId && nodes.Contains(row.FromNode) && nodes.Contains(row.ToNode))
                .GroupBy(row => (row.FromNode, row.ToNode))
                .Select(group => new RobotLegEvidenceCount(group.Key.FromNode, group.Key.ToNode, group.Count(), group.Count(row => row.Within)))
                .ToArray());
        public void Add(RobotCommand command) => Commands.Add(command);
        public void Add(RouteRobotTestRun run) => Runs.Add(run);
        public void Add(RobotLegEvidence evidence) => Evidence.Add(evidence);
        public void AddAuditLog(AuditLog auditLog) => Audits.Add(auditLog);
        public Task FlushAsync(CancellationToken ct)
        {
            Flushes++;
            return Task.CompletedTask;
        }
    }

    private sealed class FakeNotifier : IRouteTestRunNotifier
    {
        public List<(Guid RunId, Guid RouteRevisionId, string Status)> Updates { get; } = [];
        public void RouteTestRunUpdated(Guid runId, Guid routeRevisionId, string status) => Updates.Add((runId, routeRevisionId, status));
    }

    private sealed class FakeStaffNotices : IStaffNoticeNotifier
    {
        public int Count { get; private set; }
        public void StaffNoticesChanged() => Count++;
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }

    private static T Proxy<T>(Func<MethodInfo, object?[]?, object?> handle) where T : class
    {
        var proxy = DispatchProxy.Create<T, MethodProxy>();
        ((MethodProxy)(object)proxy).Handle = handle;
        return proxy;
    }

    public class MethodProxy : DispatchProxy
    {
        public Func<MethodInfo, object?[]?, object?> Handle { get; set; } = null!;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Handle(targetMethod!, args);
    }

    /// <summary>The empty answer of a method the test does not care about: an empty list, null, false or a completed task.</summary>
    private static object? Empty(Type returnType)
    {
        if (returnType == typeof(void)) return null;
        if (returnType == typeof(Task)) return Task.CompletedTask;
        if (!returnType.IsGenericType || returnType.GetGenericTypeDefinition() != typeof(Task<>)) return null;
        var result = returnType.GetGenericArguments()[0];
        object? value = result.IsGenericType && result.GetGenericTypeDefinition() is var definition &&
            (definition == typeof(IReadOnlyList<>) || definition == typeof(IReadOnlyCollection<>) || definition == typeof(IEnumerable<>))
            ? Array.CreateInstance(result.GetGenericArguments()[0], 0)
            : result.IsValueType ? Activator.CreateInstance(result) : null;
        return typeof(Task).GetMethod(nameof(Task.FromResult))!.MakeGenericMethod(result).Invoke(null, [value]);
    }
}
