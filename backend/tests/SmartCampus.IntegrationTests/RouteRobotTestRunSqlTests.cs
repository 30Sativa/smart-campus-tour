using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SmartCampus.Api.Common.Responses;
using SmartCampus.Api.Controllers;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.FleetCommands.Commands.SweepRobotCommand;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Routes.Commands.CancelRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.StartRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteLegEvidence;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionRobotTestRuns;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.StaffNotifications.Queries.ListStaffNotifications;
using SmartCampus.Application.Features.Tours.Commands.CreateTour;
using SmartCampus.Domain.Entities;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0098 on SQL Server (schema v1.34; v1.41 adds Aborted, AbortReason and the leg FailureCode): a route test run by the robot through the Fleet Commands poll/result path, the PASS
/// it writes into dbo.RouteTestRuns, and the cumulative leg evidence a TOUR GoTo adds.
/// </summary>
public sealed class RouteRobotTestRunSqlTests
{
    private const string Robot = TourReadySqlTests.Robot;

    [Fact]
    public void TheManualRecordEndpoint_IsGone_AndWritesNothing()
    {
        // The controller never reaches MediatR: no sender is needed.
        var controller = new RouteRevisionsController(null!);
        var result = controller.RecordRun(Guid.NewGuid(), Guid.NewGuid());
        var gone = Assert.IsType<ObjectResult>(result.Result);
        Assert.Equal(410, gone.StatusCode);
        var body = Assert.IsType<BaseResponse<object?>>(gone.Value);
        Assert.False(body.Success);
        Assert.Contains("\"ROUTE_TEST_MANUAL_RETIRED\"", JsonSerializer.Serialize(body.Errors));
    }

    [Fact]
    public void RouteTestRunEndpoints_AreTechnicalStaffOnly()
    {
        var roles = typeof(RouteRobotTestController).GetCustomAttributes(typeof(Microsoft.AspNetCore.Authorization.AuthorizeAttribute), false)
            .Cast<Microsoft.AspNetCore.Authorization.AuthorizeAttribute>().Single().Roles;
        Assert.Equal(SmartCampus.Application.Common.Authentication.ApplicationRoles.TechnicalStaff, roles);
    }

    [SchemaV11Fact]
    public async Task ARobotRun_DrivesEveryLegInDefaultOrder_WritesTheRoutePass_AndATourCanBeCreatedOnIt()
    {
        await using var h = await Harness();
        var revision = await UntestedRevisionAsync(h);
        Assert.Equal(RouteLegCoverage.NotTested, revision.VerificationStatus);
        await RobotReadyAsync(h);

        var preview = await h.Send(new ListRouteRevisionRobotTestRunsQuery(revision.RevisionId));
        Assert.True(preview.CanStart);
        Assert.Equal(Robot, preview.ReadyRobotCode);
        var started = await h.Send(new StartRouteRobotTestRunCommand(revision.RevisionId, h.TechnicalId));
        Assert.Equal((RouteRobotTestRunStatuses.Queued, 4), (started.Status, started.LegCount));
        var busy = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new StartRouteRobotTestRunCommand(revision.RevisionId, h.TechnicalId)));
        Assert.Equal("ROBOT_BUSY", busy.Code);

        var stream = Guid.NewGuid();
        await PushTelemetryAsync(h, revision.MapKey, stream);
        for (var leg = 0; leg < 4; leg++)
        {
            var polled = await h.Send(new PollRobotCommandCommand(Robot, stream));
            var command = polled.Command ?? throw new Xunit.Sdk.XunitException($"No command for leg {leg}.");
            Assert.Equal((RobotCommandKinds.GoTo, RobotCommandPurposes.RouteTest), (command.Kind, command.Purpose));
            Assert.Null(command.LegId);
            var running = await h.Send(new GetRouteRobotTestRunQuery(started.Id));
            Assert.Equal((RouteRobotTestRunStatuses.Running, leg), (running.Status, running.CurrentLegIndex));
            Assert.Equal(RouteRobotTestLegStatuses.Running, running.Legs[leg].Status);
            await h.Send(new ReportCommandResultCommand(Robot, command.Id, null, stream, CommandResultPhases.Terminal,
                RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow,
                ArrivedPose: new CommandArrivedPose((double)command.X!.Value + 0.2, (double)command.Y!.Value, 0.0, "map", h.MapId)));
        }

        var passed = await h.Send(new GetRouteRobotTestRunQuery(started.Id));
        Assert.Equal(RouteRobotTestRunStatuses.Passed, passed.Status);
        Assert.NotNull(passed.PassedRouteTestRunId);
        Assert.All(passed.Legs, leg => Assert.Equal(RouteRobotTestLegStatuses.Arrived, leg.Status));
        var view = await h.Send(new GetRouteRevisionQuery(revision.RouteId, revision.RevisionId, false));
        Assert.Equal(("PASS", passed.PassedRouteTestRunId), (view.VerificationStatus, view.EffectiveTestRunId));
        Assert.Null(view.LatestRobotRunFailure);

        await using (var db = h.Context())
        {
            var pass = await db.RouteTestRuns.AsNoTracking().SingleAsync(run => run.Id == passed.PassedRouteTestRunId);
            Assert.Equal(RouteVerificationMethods.RobotRun, pass.VerificationMethod);
            Assert.Equal(("PASS", h.TechnicalId, h.TechnicalId), (pass.ResultCode, pass.CheckedByUserId, pass.ParticipatingStaffUserId));
            var evidence = await db.RobotLegEvidences.AsNoTracking().Where(row => row.RouteRobotTestRunId == started.Id).ToArrayAsync();
            Assert.Equal(3, evidence.Length);
            Assert.All(evidence, row => Assert.True(row.Within));
        }
        var legs = await h.Send(new GetRouteLegEvidenceQuery(revision.RevisionId));
        Assert.All(legs.Legs, leg => Assert.Equal((1, 1), (leg.TimesRun, leg.TimesWithin)));

        // The revision is PASS: a Tour can be created on it, and it is not tested again.
        var tour = await h.Send(new CreateTourCommand(h.StaffId, new(Guid.NewGuid(), new("Tour sau chạy thử robot", null, revision.RevisionId,
            Robot, h.OperatorId, h.Start.AddDays(1), null, 20))));
        Assert.NotEqual(Guid.Empty, tour.Id);
        var again = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new StartRouteRobotTestRunCommand(revision.RevisionId, h.TechnicalId)));
        Assert.Equal("ROUTE_ALREADY_PASSED", again.Code);
    }

    // 18/12/2026 rule: a light error (deviation, FAILED from Nav2) fails that leg and the robot drives on; a heavy one
    // (timeout, e-stop) stops the run Aborted. The harness route has four legs: CURRENT->S, S->stop 1, stop 1->stop 2, stop 2->S.

    [SchemaV11Fact]
    public async Task ALegThatDeviates_TheRobotDrivesOn_TheRunFailsWithOneFailedStop_AndWritesNoPass()
    {
        await using var h = await Harness();
        var (revision, started, stream) = await StartedAsync(h);

        for (var leg = 0; leg < 4; leg++)
        {
            var command = (await h.Send(new PollRobotCommandCommand(Robot, stream))).Command
                ?? throw new Xunit.Sdk.XunitException($"No command for leg {leg}.");
            // Leg 1 (S -> first stop) stops 1 m off; the robot is still sent on to legs 2 and 3.
            var offset = leg == 1 ? 1.0 : 0.0;
            await h.Send(new ReportCommandResultCommand(Robot, command.Id, null, stream, CommandResultPhases.Terminal,
                RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow,
                ArrivedPose: new CommandArrivedPose((double)command.X!.Value + offset, (double)command.Y!.Value, 0.0, "map", h.MapId)));
        }

        var failed = await h.Send(new GetRouteRobotTestRunQuery(started.Id));
        Assert.Equal((RouteRobotTestRunStatuses.Failed, RouteRobotTestProgress.LegsFailedCode, (string?)null),
            (failed.Status, failed.FailureCode, failed.AbortReason));
        Assert.Equal("Tuyến chưa đạt · 1 điểm lỗi.", failed.FailureMessage);
        Assert.Equal([RouteRobotTestLegStatuses.Arrived, RouteRobotTestLegStatuses.Deviated, RouteRobotTestLegStatuses.Arrived,
            RouteRobotTestLegStatuses.Arrived], failed.Legs.Select(leg => leg.Status));
        var stop = Assert.Single(failed.FailedStops);
        Assert.Equal((1, h.Route.Stops[0].Name, "DEVIATED"), (stop.LegIndex, stop.PoiName, stop.Reason));
        Assert.Equal(1.0, stop.OffsetM!.Value, 3);
        Assert.Null(failed.PassedRouteTestRunId);
        Assert.Null((await h.Send(new PollRobotCommandCommand(Robot, stream))).Command);
        var listed = Assert.Single((await h.Send(new ListRouteRevisionRobotTestRunsQuery(revision.RevisionId))).Runs);
        Assert.NotNull(Assert.Single(listed.FailedStops).ProposalId);
        // Staff's bell names the route and the failed point, so Staff knows what to fix.
        var bell = Assert.Single(await h.Send(new ListStaffNotificationsQuery(20)),
            notice => notice.Action == StaffNotificationActions.RouteRobotTestFailed);
        Assert.Equal((revision.RouteId, revision.Name, revision.RevisionNumber, RouteRobotTestProgress.LegsFailedCode),
            (bell.TargetId!.Value, bell.Subject, bell.RevisionNumber!.Value, bell.ResultCode));
        var point = Assert.Single(bell.FailedPoints!);
        Assert.Equal((h.Route.Stops[0].Name, stop.FromPoiName, "DEVIATED"), (point.PoiName, point.FromPoiName, point.Reason));
        Assert.Equal(1.0, point.OffsetM!.Value, 3);
        var view = await h.Send(new GetRouteRevisionQuery(revision.RouteId, revision.RevisionId, false));
        Assert.Equal(RouteLegCoverage.NotTested, view.VerificationStatus);
        // The Staff route page reads the failed point from the revision itself; the POI keeps its verification.
        var failure = Assert.IsType<RouteRobotRunFailureView>(view.LatestRobotRunFailure);
        Assert.Equal(started.Id, failure.RunId);
        var shown = Assert.Single(failure.FailedPoints);
        Assert.Equal((h.Route.Stops[0].Name, "DEVIATED", (Guid?)h.Route.Stops[0].PoiRevisionId), (shown.PoiName, shown.Reason, shown.PoiRevisionId));
        Assert.NotNull(shown.ProposalId);
        await using var db = h.Context();
        Assert.False(await db.RouteTestRuns.AsNoTracking().AnyAsync(run => run.RouteRevisionId == revision.RevisionId));
        var legs = await db.RouteRobotTestLegs.AsNoTracking().Where(leg => leg.RunId == started.Id)
            .OrderBy(leg => leg.LegIndex).ToArrayAsync();
        Assert.Equal([null, "DEVIATED", null, null], legs.Select(leg => leg.FailureCode));
        // Every route leg driven is evidence, the deviated one outside the threshold.
        Assert.Equal([false, true, true], (await db.RobotLegEvidences.AsNoTracking().Where(row => row.RouteRobotTestRunId == started.Id)
            .ToArrayAsync()).OrderBy(row => legs.Single(leg => leg.RobotCommandId == row.RobotCommandId).LegIndex).Select(row => row.Within));
    }

    [SchemaV11Fact]
    public async Task ANav2Failure_TheRobotDrivesOn_TheRunFailsWithOneFailedStop()
    {
        await using var h = await Harness();
        var (_, started, stream) = await StartedAsync(h);

        for (var leg = 0; leg < 4; leg++)
        {
            var command = (await h.Send(new PollRobotCommandCommand(Robot, stream))).Command!;
            if (leg == 1)
                await h.Send(new ReportCommandResultCommand(Robot, command.Id, null, stream, CommandResultPhases.Terminal,
                    RobotCommandStates.Failed, "NAV2_ABORTED", DateTimeOffset.UtcNow));
            else
                await h.Send(new ReportCommandResultCommand(Robot, command.Id, null, stream, CommandResultPhases.Terminal,
                    RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow,
                    ArrivedPose: new CommandArrivedPose((double)command.X!.Value, (double)command.Y!.Value, 0.0, "map", h.MapId)));
        }

        var failed = await h.Send(new GetRouteRobotTestRunQuery(started.Id));
        Assert.Equal((RouteRobotTestRunStatuses.Failed, RouteRobotTestProgress.LegsFailedCode), (failed.Status, failed.FailureCode));
        Assert.Equal([RouteRobotTestLegStatuses.Arrived, RouteRobotTestLegStatuses.Failed, RouteRobotTestLegStatuses.Arrived,
            RouteRobotTestLegStatuses.Arrived], failed.Legs.Select(leg => leg.Status));
        var stop = Assert.Single(failed.FailedStops);
        Assert.Equal(("NAV2_ABORTED", (double?)null), (stop.Reason, stop.OffsetM));
    }

    [SchemaV11Fact]
    public async Task ALegPastItsTime_AbortsTheRun_TheLaterLegsStayPending()
    {
        await using var h = await Harness();
        var (_, started, stream) = await StartedAsync(h);
        var first = (await h.Send(new PollRobotCommandCommand(Robot, stream))).Command!;
        await h.Send(new ReportCommandResultCommand(Robot, first.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow,
            ArrivedPose: new CommandArrivedPose((double)first.X!.Value, (double)first.Y!.Value, 0.0, "map", h.MapId)));
        var late = (await h.Send(new PollRobotCommandCommand(Robot, stream))).Command!;
        // The robot never acknowledges leg 1: its accept window is already over when the sweeper looks.
        await h.Database.ExecuteAsync($"""
            UPDATE dbo.RobotCommands SET IssuedAt = DATEADD(MINUTE, -10, SYSDATETIMEOFFSET()), DeliveredAt = DATEADD(MINUTE, -10, SYSDATETIMEOFFSET()),
                AcceptBy = DATEADD(MINUTE, -5, SYSDATETIMEOFFSET()) WHERE Id = '{late.Id}';
            """);
        Assert.True(await h.Send(new SweepRobotCommandCommand(late.Id)));

        var aborted = await h.Send(new GetRouteRobotTestRunQuery(started.Id));
        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.Timeout), (aborted.Status, aborted.AbortReason));
        Assert.Equal([RouteRobotTestLegStatuses.Arrived, RouteRobotTestLegStatuses.Failed, RouteRobotTestLegStatuses.Pending,
            RouteRobotTestLegStatuses.Pending], aborted.Legs.Select(leg => leg.Status));
        Assert.Empty(aborted.FailedStops);
        await using var db = h.Context();
        var row = await db.RouteRobotTestRuns.AsNoTracking().SingleAsync(run => run.Id == started.Id);
        Assert.Equal(("Aborted", "TIMEOUT"), (row.Status, row.AbortReason));
    }

    [SchemaV11Fact]
    public async Task CancellingARouteTest_WhileTheRobotReports_WaitsWithoutHoldingTheRun()
    {
        await using var h = await Harness();
        var (_, started, stream) = await StartedAsync(h);
        var command = (await h.Send(new PollRobotCommandCommand(Robot, stream))).Command!;

        await LockOrder.AssertWaitsWithoutHoldingAsync(h.Database.ConnectionString, LockOrder.Command(command.Id), LockOrder.Row("RouteRobotTestRuns", started.Id),
            () => h.Send(new CancelRouteRobotTestRunCommand(started.Id, h.TechnicalId)));

        var cancelled = await h.Send(new GetRouteRobotTestRunQuery(started.Id));
        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.Cancelled), (cancelled.Status, cancelled.AbortReason));
    }

    [SchemaV11Fact]
    public async Task AnEStop_AbortsTheRun_WithReasonEStop()
    {
        await using var h = await Harness();
        var (_, started, stream) = await StartedAsync(h);
        var command = (await h.Send(new PollRobotCommandCommand(Robot, stream))).Command!;
        await h.Send(new ReportCommandResultCommand(Robot, command.Id, null, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Failed, "ESTOP_TRIGGERED", DateTimeOffset.UtcNow));

        var aborted = await h.Send(new GetRouteRobotTestRunQuery(started.Id));
        Assert.Equal((RouteRobotTestRunStatuses.Aborted, RouteRobotTestAbortReasons.EStop, "ESTOP_TRIGGERED"),
            (aborted.Status, aborted.AbortReason, aborted.FailureCode));
        Assert.Equal([RouteRobotTestLegStatuses.Failed, RouteRobotTestLegStatuses.Pending, RouteRobotTestLegStatuses.Pending,
            RouteRobotTestLegStatuses.Pending], aborted.Legs.Select(leg => leg.Status));
        Assert.Null((await h.Send(new PollRobotCommandCommand(Robot, stream))).Command);
        // A stopped run is Technical's matter: Staff's bell shows nothing for it.
        Assert.DoesNotContain(await h.Send(new ListStaffNotificationsQuery(20)), notice => notice.Action.StartsWith("ROUTE_TEST_RUN_"));
    }

    [SchemaV11Fact]
    public async Task ATourGoToThatArrives_WritesLegEvidence_AndTheRevisionCountsIt()
    {
        await using var h = await Harness();
        var stop = h.Route.Stops[0];
        var stream = Guid.NewGuid();
        var legId = Guid.NewGuid();
        var now = DateTimeOffset.UtcNow;
        Guid commandId;
        await using (var db = h.Context())
        {
            var robot = await db.Robots.AsNoTracking().SingleAsync(item => item.RobotCode == Robot);
            // The first leg of the harness Tour, as Start writes it, delivered to the robot.
            var goTo = RobotCommand.GoTo(robot.Id, h.TourId, legId, RobotLegKinds.ToPoi, stop.Id, h.Route.MapKey, "map",
                stop.X, stop.Y, stop.Yaw, now, now.AddSeconds(30), null);
            goTo.Deliver(stream, now);
            db.RobotCommands.Add(goTo);
            await db.SaveChangesAsync();
            commandId = goTo.Id;
        }

        await h.Send(new ReportCommandResultCommand(Robot, commandId, legId, stream, CommandResultPhases.Terminal,
            RobotCommandStates.Arrived, null, now, ArrivedPose: new CommandArrivedPose((double)stop.X + 0.3, (double)stop.Y, 0.0, "map", h.MapId)));

        await using (var db = h.Context())
        {
            var row = await db.RobotLegEvidences.AsNoTracking().SingleAsync(item => item.RobotCommandId == commandId);
            Assert.Equal((h.TourId, (Guid?)null, h.MapId), (row.TourId!.Value, row.RouteRobotTestRunId, row.MapVersionId));
            Assert.Equal((RouteLegNodes.Start, RouteLegNodes.Poi(stop.PoiRevisionId), true), (row.FromNode, row.ToNode, row.Within));
            Assert.Equal(0.3, row.DistanceErrorM, 6);
        }
        var legs = await h.Send(new GetRouteLegEvidenceQuery(h.Route.RevisionId));
        Assert.Equal((RouteLegNodes.Start, 1, 1), (legs.Legs[0].FromNode, legs.Legs[0].TimesRun, legs.Legs[0].TimesWithin));
        Assert.All(legs.Legs.Skip(1), leg => Assert.Equal(0, leg.TimesRun));
    }

    /// <summary>The Tour READY harness (one robot ready on its map, two verified POIs, a manual PASS route), with telemetry kept fresh.</summary>
    private static Task<TourReadySqlTests.Harness> Harness() => TourReadySqlTests.Harness.Create(services =>
        services.AddSingleton(new FleetCommandSettings(maxTelemetryAgeSeconds: 86400)));

    /// <summary>A new submitted revision of the harness route on another start heading: another path, so NOT_TESTED.</summary>
    private static async Task<RouteRevisionView> UntestedRevisionAsync(TourReadySqlTests.Harness h)
    {
        var route = h.Route;
        var saved = await h.Send(new SaveRouteRevisionCommand(h.StaffId, route.RouteId, new RouteRevisionDraftInput(Guid.NewGuid(),
            route.RevisionNumber, "Tuyến chạy thử robot", null, route.MapVersionId, route.StartX, route.StartY, 1.5m, route.EndMode,
            route.EndX, route.EndY, route.EndYaw,
            route.Stops.Select(stop => new RouteRevisionStopInput(stop.PoiRevisionId, stop.DwellSeconds, stop.HeadSteps)).ToArray())));
        await h.Send(new SubmitRouteRevisionCommand(h.StaffId, saved.RouteId, saved.RevisionId, new(Guid.NewGuid(), saved.RevisionNumber)));
        return await h.Send(new GetRouteRevisionQuery(saved.RouteId, saved.RevisionId, false));
    }

    /// <summary>An untested revision, its robot ready, a run started and telemetry on a new stream.</summary>
    private static async Task<(RouteRevisionView Revision, RouteRobotTestRunView Run, Guid Stream)> StartedAsync(TourReadySqlTests.Harness h)
    {
        var revision = await UntestedRevisionAsync(h);
        await RobotReadyAsync(h);
        var started = await h.Send(new StartRouteRobotTestRunCommand(revision.RevisionId, h.TechnicalId));
        var stream = Guid.NewGuid();
        await PushTelemetryAsync(h, revision.MapKey, stream);
        return (revision, started, stream);
    }

    /// <summary>The harness robot has loaded its map and runs Nav2 (the route test conditions beyond readiness).</summary>
    private static async Task RobotReadyAsync(TourReadySqlTests.Harness h)
    {
        await RobotReadinessTestSupport.CompleteMapLoadAsync(h.Database.ConnectionString, Robot, h.MapId,
            h.Service<TimeProvider>().GetUtcNow());
        await h.Database.ExecuteAsync($"UPDATE dbo.Robots SET NavActive = 1 WHERE RobotCode = N'{Robot}';");
    }

    private static async Task PushTelemetryAsync(TourReadySqlTests.Harness h, string mapKey, Guid stream)
    {
        var now = h.Service<TimeProvider>().GetUtcNow();
        var identity = new FleetRobotIdentity(Robot, "PHYSICAL", "AMR Ready", false, mapKey, "map");
        var report = new FleetTelemetryReport(Robot, stream, 1, now, mapKey, "map",
            new FleetPose(2.5, 2.5, 0.0, now), "IDLE", null, true, true, null, 95.0, NavActive: true);
        await h.Service<IFleetTelemetryStore>().ApplyAsync(new FleetTelemetrySnapshot(identity, report, now), CancellationToken.None);
    }
}
