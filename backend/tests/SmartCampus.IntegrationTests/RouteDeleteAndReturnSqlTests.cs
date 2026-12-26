using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.MapPoi.Commands.DeletePoiProposal;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiProposal;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Routes.Commands.CancelRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Commands.DeleteVersionedRoute;
using SmartCampus.Application.Features.Routes.Commands.ReturnRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.StartRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRobotTestRun;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionQueue;
using SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionRobotTestRuns;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Application.Features.Tours.Commands.CancelTour;
using SmartCampus.Domain.Entities;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0102 on SQL Server (schema v1.39): a route or POI is deleted for good only while no Tour uses the route and no route
/// stops at the POI; otherwise it can only be retired. Technical Staff return a submitted route revision to Staff.
/// </summary>
public sealed class RouteDeleteAndReturnSqlTests
{
    private const string Robot = TourReadySqlTests.Robot;

    [SchemaV11Fact]
    public async Task APassedRouteWithNoTour_IsDeleted_WithItsRevisionsRunsLegsAndEvidence()
    {
        await using var h = await Harness();
        var route = await NewSubmittedRouteAsync(h, "Tuyến sẽ xóa");
        await RobotReadyAsync(h);
        var run = await DriveToPassAsync(h, route);
        var passed = await h.Send(new GetRouteRevisionQuery(route.RouteId, route.RevisionId, false));
        Assert.Equal("PASS", passed.VerificationStatus);
        Assert.True(passed.CanDelete);
        Assert.Empty(passed.DeleteBlockedBy!);

        var deleted = await h.Send(new DeleteVersionedRouteCommand(h.StaffId, route.RouteId));

        Assert.Equal((1, 1, 1), (deleted.DeletedRevisions, deleted.DeletedTestRuns, deleted.DeletedRobotTestRuns));
        await using var db = h.Context();
        Assert.False(await db.Routes.AsNoTracking().AnyAsync(item => item.Id == route.RouteId));
        Assert.False(await db.RouteRevisions.AsNoTracking().AnyAsync(item => item.RouteId == route.RouteId));
        Assert.False(await db.RouteRevisionStops.AsNoTracking().AnyAsync(item => item.RouteRevisionId == route.RevisionId));
        Assert.False(await db.RouteTestRuns.AsNoTracking().AnyAsync(item => item.RouteRevisionId == route.RevisionId));
        Assert.False(await db.RouteRobotTestRuns.AsNoTracking().AnyAsync(item => item.Id == run));
        Assert.False(await db.RouteRobotTestLegs.AsNoTracking().AnyAsync(item => item.RunId == run));
        Assert.False(await db.RobotLegEvidences.AsNoTracking().AnyAsync(item => item.RouteRobotTestRunId == run));
        // The harness route and its Tour are untouched; the robot commands of the run are kept.
        Assert.True(await db.Routes.AsNoTracking().AnyAsync(item => item.Id == h.Route.RouteId));
        Assert.True(await db.RobotCommands.AsNoTracking().AnyAsync(item => item.Purpose == "ROUTE_TEST"));
        var audit = await db.AuditLogs.AsNoTracking().SingleAsync(item => item.Action == RouteDeletion.DeletedAudit && item.EntityId == route.RouteId.ToString("D"));
        using var data = System.Text.Json.JsonDocument.Parse(audit.DataJson!);
        Assert.Equal("Tuyến sẽ xóa", data.RootElement.GetProperty("Name").GetString());
        Assert.Equal(1, data.RootElement.GetProperty("RevisionCount").GetInt32());
    }

    [SchemaV11Fact]
    public async Task ARouteWhoseOnlyTourWasCancelled_IsNotDeleted()
    {
        await using var h = await Harness();
        await h.Send(new CancelTourCommand(h.TourId, h.StaffId, new(Guid.NewGuid(), await h.Version(), "Đổi lịch")));
        var view = await h.Send(new GetRouteRevisionQuery(h.Route.RouteId, h.Route.RevisionId, false));
        Assert.False(view.CanDelete);
        Assert.Equal(["Tour READY"], view.DeleteBlockedBy!);

        var refused = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new DeleteVersionedRouteCommand(h.StaffId, h.Route.RouteId)));

        Assert.Equal(RouteDeletion.HasToursCode, refused.Code);
        Assert.Contains("Tour READY", refused.Message);
        Assert.Equal([("TOUR", "Tour READY")], refused.Blockers!.Select(item => (item.Code, item.Message)));
        await using var db = h.Context();
        Assert.True(await db.RouteRevisions.AsNoTracking().AnyAsync(item => item.RouteId == h.Route.RouteId));
    }

    [SchemaV11Fact]
    public async Task APoiInARetiredRoute_IsNotDeleted_AndAPoiInNoRoute_IsDeletedWithItsHistory()
    {
        await using var h = await Harness();
        await h.Database.ExecuteAsync($"UPDATE dbo.Routes SET IsActive = 0 WHERE Id = '{h.Route.RouteId}';");
        var used = h.Route.Stops[0].PoiRevisionId;
        Guid usedProposal;
        await using (var db = h.Context())
            usedProposal = (await db.PoiProposalRevisions.AsNoTracking().SingleAsync(item => item.Id == used)).ProposalId;

        var refused = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new DeletePoiProposalCommand(h.StaffId, usedProposal)));
        Assert.Equal(DeletePoiProposalCommandHandler.InRouteCode, refused.Code);
        Assert.Equal([("ROUTE", "Tuyến READY")], refused.Blockers!.Select(item => (item.Code, item.Message)));
        var usedView = await h.Send(new GetPoiProposalQuery(usedProposal));
        Assert.False(usedView.CanDelete);
        Assert.Equal(["Tuyến READY"], usedView.DeleteBlockedBy!);

        var free = await h.VerifiedPoi(h.MapId, "Điểm chưa dùng", 1.5m, 3.0m);
        Guid freeProposal;
        await using (var db = h.Context())
            freeProposal = (await db.PoiProposalRevisions.AsNoTracking().SingleAsync(item => item.Id == free)).ProposalId;
        Assert.True((await h.Send(new GetPoiProposalQuery(freeProposal))).CanDelete);

        var deleted = await h.Send(new DeletePoiProposalCommand(h.StaffId, freeProposal));

        Assert.Equal(("Điểm chưa dùng", 1), (deleted.Name, deleted.DeletedRevisions));
        await using var check = h.Context();
        Assert.False(await check.PoiProposals.AsNoTracking().AnyAsync(item => item.Id == freeProposal));
        Assert.False(await check.PoiProposalRevisions.AsNoTracking().AnyAsync(item => item.ProposalId == freeProposal));
        Assert.False(await check.PoiVerificationRecords.AsNoTracking().AnyAsync(item => item.ProposalRevisionId == free));
        Assert.False(await check.PoiNarrationRevisions.AsNoTracking().AnyAsync(item => item.ProposalId == freeProposal));
        Assert.True(await check.PoiProposals.AsNoTracking().AnyAsync(item => item.Id == usedProposal));
        Assert.True(await check.AuditLogs.AsNoTracking().AnyAsync(item =>
            item.Action == DeletePoiProposalCommandHandler.DeletedAudit && item.EntityId == freeProposal.ToString("D")));
    }

    [SchemaV11Fact]
    public async Task AReturn_IsRefusedWhileARunIsOpen_ThenBlocksTheRun_AndANewRevisionRunsAgain()
    {
        await using var h = await Harness();
        var route = await NewSubmittedRouteAsync(h, "Tuyến trả lại");
        await RobotReadyAsync(h);
        var started = await h.Send(new StartRouteRobotTestRunCommand(route.RevisionId, h.TechnicalId));

        var open = await Assert.ThrowsAsync<ConflictException>(() => h.Send(Return(h, route.RevisionId)));
        Assert.Equal(RouteRevisionReturns.RunOpenCode, open.Code);

        await h.Send(new CancelRouteRobotTestRunCommand(started.Id, h.TechnicalId));
        var returned = await h.Send(Return(h, route.RevisionId));
        Assert.Equal(RouteRevisionReturns.Returned, returned.VerificationStatus);
        Assert.Equal("Điểm dừng thứ hai đặt sai phòng.", returned.ReturnReason);
        Assert.Equal(h.TechnicalId, returned.ReturnedBy!.UserId);

        var run = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new StartRouteRobotTestRunCommand(route.RevisionId, h.TechnicalId)));
        Assert.Equal(RouteRevisionReturns.ReturnedCode, run.Code);
        var again = await Assert.ThrowsAsync<ConflictException>(() => h.Send(Return(h, route.RevisionId)));
        Assert.Equal(RouteRevisionReturns.ReturnedCode, again.Code);
        Assert.DoesNotContain(await h.Send(new ListRouteRevisionQueueQuery()), item => item.RevisionId == route.RevisionId);

        // Staff fix the route: a new revision, submitted, waits for its run and can be run; the returned one stays as history.
        var fixedRevision = await ResubmitAsync(h, route);
        var preview = await h.Send(new ListRouteRevisionRobotTestRunsQuery(fixedRevision.RevisionId));
        Assert.True(preview.CanStart, preview.BlockerMessage);
        await h.Send(new StartRouteRobotTestRunCommand(fixedRevision.RevisionId, h.TechnicalId));
        var history = await h.Send(new GetRouteRevisionQuery(route.RouteId, fixedRevision.RevisionId, true));
        Assert.Equal(RouteRevisionReturns.Returned, history.RevisionHistory.Single(item => item.RevisionId == route.RevisionId).VerificationStatus);
        await using var db = h.Context();
        var row = await db.RouteRevisionReturns.AsNoTracking().SingleAsync(item => item.RouteRevisionId == route.RevisionId);
        Assert.Equal((h.TechnicalId, "Điểm dừng thứ hai đặt sai phòng."), (row.ReturnedByUserId, row.ReturnReason));
        Assert.True(await db.AuditLogs.AsNoTracking().AnyAsync(item => item.Action == RouteRevisionReturns.ReturnedAudit &&
            item.EntityId == route.RevisionId.ToString("D")));
    }

    [SchemaV11Fact]
    public async Task APassedRoute_IsNotReturned()
    {
        await using var h = await Harness();

        var refused = await Assert.ThrowsAsync<ConflictException>(() => h.Send(Return(h, h.Route.RevisionId)));

        Assert.Equal(RouteRobotTestPreconditions.AlreadyPassedCode, refused.Code);
        await using var db = h.Context();
        Assert.False(await db.RouteRevisionReturns.AsNoTracking().AnyAsync());
    }

    [Fact]
    public void AReturnReason_NeedsTenCharacters()
    {
        var validator = new ReturnRouteRevisionCommandValidator();
        Assert.False(validator.Validate(new ReturnRouteRevisionCommand(Guid.NewGuid(), Guid.NewGuid(), new("  ngắn quá  "))).IsValid);
        Assert.False(validator.Validate(new ReturnRouteRevisionCommand(Guid.NewGuid(), Guid.NewGuid(), new(null))).IsValid);
        Assert.True(validator.Validate(new ReturnRouteRevisionCommand(Guid.NewGuid(), Guid.NewGuid(), new("Sai điểm dừng"))).IsValid);
    }

    [SchemaV11Fact]
    public async Task ANewerSubmittedRevision_ReplacesTheOlderOneInTheQueue()
    {
        await using var h = await Harness();
        var first = await NewSubmittedRouteAsync(h, "Tuyến sửa hai lần");
        Assert.Contains(await h.Send(new ListRouteRevisionQueueQuery()), item => item.RevisionId == first.RevisionId);

        // Staff edit and submit again before any run: Technical sees only the newest revision of the route, once.
        var second = await ResubmitAsync(h, first);
        // Each save must differ from the one before, or it is refused as unchanged.
        var third = await ResubmitAsync(h, second, startYaw: 0.7m);
        var queued = (await h.Send(new ListRouteRevisionQueueQuery())).Where(item => item.RouteId == first.RouteId).ToArray();
        Assert.Equal(third.RevisionId, Assert.Single(queued).RevisionId);
    }

    private static ReturnRouteRevisionCommand Return(TourReadySqlTests.Harness h, Guid revisionId) =>
        new(h.TechnicalId, revisionId, new("Điểm dừng thứ hai đặt sai phòng."));

    private static Task<TourReadySqlTests.Harness> Harness() => TourReadySqlTests.Harness.Create(services =>
        services.AddSingleton(new FleetCommandSettings(maxTelemetryAgeSeconds: 86400)));

    /// <summary>A new route on the harness map and POIs, submitted and not yet run; no Tour uses it.</summary>
    private static async Task<RouteRevisionView> NewSubmittedRouteAsync(TourReadySqlTests.Harness h, string name)
    {
        var source = h.Route;
        var saved = await h.Send(new SaveRouteRevisionCommand(h.StaffId, null, new RouteRevisionDraftInput(Guid.NewGuid(), 0, name, null,
            source.MapVersionId, source.StartX, source.StartY, 1.5m, "LAST_POI", null, null, null,
            source.Stops.Select(stop => new RouteRevisionStopInput(stop.PoiRevisionId, stop.DwellSeconds, stop.HeadSteps)).ToArray())));
        await h.Send(new SubmitRouteRevisionCommand(h.StaffId, saved.RouteId, saved.RevisionId, new(Guid.NewGuid(), saved.RevisionNumber)));
        return await h.Send(new GetRouteRevisionQuery(saved.RouteId, saved.RevisionId, false));
    }

    /// <summary>Staff save a new revision of the route with another start heading, and submit it.</summary>
    private static async Task<RouteRevisionView> ResubmitAsync(TourReadySqlTests.Harness h, RouteRevisionView route, decimal startYaw = 0.5m)
    {
        var saved = await h.Send(new SaveRouteRevisionCommand(h.StaffId, route.RouteId, new RouteRevisionDraftInput(Guid.NewGuid(),
            route.RevisionNumber, route.Name, null, route.MapVersionId, route.StartX, route.StartY, startYaw, route.EndMode,
            route.EndX, route.EndY, route.EndYaw,
            route.Stops.Select(stop => new RouteRevisionStopInput(stop.PoiRevisionId, stop.DwellSeconds, stop.HeadSteps)).ToArray())));
        await h.Send(new SubmitRouteRevisionCommand(h.StaffId, saved.RouteId, saved.RevisionId, new(Guid.NewGuid(), saved.RevisionNumber)));
        return await h.Send(new GetRouteRevisionQuery(saved.RouteId, saved.RevisionId, false));
    }

    /// <summary>The robot drives every leg of the revision on target; returns the run id.</summary>
    private static async Task<Guid> DriveToPassAsync(TourReadySqlTests.Harness h, RouteRevisionView route)
    {
        var started = await h.Send(new StartRouteRobotTestRunCommand(route.RevisionId, h.TechnicalId));
        var stream = Guid.NewGuid();
        await PushTelemetryAsync(h, route.MapKey, stream);
        for (var leg = 0; leg < started.LegCount; leg++)
        {
            var command = (await h.Send(new PollRobotCommandCommand(Robot, stream))).Command
                ?? throw new Xunit.Sdk.XunitException($"No command for leg {leg}.");
            await h.Send(new ReportCommandResultCommand(Robot, command.Id, null, stream, CommandResultPhases.Terminal,
                RobotCommandStates.Arrived, null, DateTimeOffset.UtcNow,
                ArrivedPose: new CommandArrivedPose((double)command.X!.Value, (double)command.Y!.Value, 0.0, "map", h.MapId)));
        }
        Assert.Equal(RouteRobotTestRunStatuses.Passed, (await h.Send(new GetRouteRobotTestRunQuery(started.Id))).Status);
        return started.Id;
    }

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
