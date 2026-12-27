using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.ReactivatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiProposal;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiProposals;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Application.Features.Routes.Commands.SetVersionedRouteAvailability;
using SmartCampus.Application.Features.Routes.Commands.SubmitRouteRevision;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Routes.Queries.ListVersionedRoutes;
using SmartCampus.Application.Features.Tours.Commands.CreateTour;
using SmartCampus.Application.Features.Tours.Commands.MarkTourReady;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0062 follow-up on a real database: no new Tour (regular or quick) on a route revision with a retired POI;
/// a Tour created before keeps working and says so.
/// </summary>
public sealed class TourRetiredPoiSqlTests
{
    private const string Reason = "Đoàn đến sớm hơn dự kiến.";

    [SchemaV11Fact]
    public async Task NewTours_AreRefusedWhileARoutePoiIsRetired_AndAllowedAfterReactivation()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        var poi = await RoutePoi(h, "Thư viện");
        var retired = await h.Send(new RetirePoiProposalCommand(h.StaffId, poi.Id, new(Guid.NewGuid(), poi.RowVersion)));

        var regular = await Assert.ThrowsAsync<ConflictException>(() => h.CreateTour(h.Start.AddDays(2)));
        Assert.Equal("ROUTE_HAS_RETIRED_POI", regular.Code);
        Assert.Equal("Tuyến có POI đã ngưng dùng: Thư viện. Lưu phiên bản tuyến mới không có POI này, hoặc dùng lại POI.", regular.Message);
        var quick = await Assert.ThrowsAsync<ConflictException>(() => h.CreateQuickTour(Reason));
        Assert.Equal("ROUTE_HAS_RETIRED_POI", quick.Code);
        await using (var db = h.Context())
            Assert.Equal(1, await db.Tours.CountAsync());

        // The route says so on its current revision, for the route pages and the Tour page alike.
        Assert.Equal(["Thư viện"], (await h.Send(new GetRouteRevisionQuery(h.Route.RouteId, null, false))).RetiredPoiNames);
        Assert.Equal(["Thư viện"], (await h.Detail()).RouteRevision!.RetiredPoiNames);
        // The route list, which the Tour-create form reads, says so too, so the form can disable the route.
        var listed = (await h.Send(new ListVersionedRoutesQuery(h.Route.Name, h.Route.MapVersionId, 1, 100, "name"))).Items
            .Single(item => item.RouteId == h.Route.RouteId);
        Assert.Equal(["Thư viện"], listed.RetiredPoiNames);

        await h.Send(new ReactivatePoiProposalCommand(h.StaffId, poi.Id, new(Guid.NewGuid(), retired.RowVersion)));
        Assert.Empty((await h.Detail()).RouteRevision!.RetiredPoiNames!);
        await h.CreateTour(h.Start.AddDays(2));
        await h.CreateQuickTour(Reason);
        await using (var db = h.Context())
            Assert.Equal(3, await db.Tours.CountAsync());
    }

    [SchemaV11Fact]
    public async Task ADiscardedPoi_AlsoBlocksANewTour()
    {
        // A route stop's POI cannot normally be discarded (POI_PROPOSAL_IN_ROUTE); this stands in for older data.
        await using var h = await TourReadySqlTests.Harness.Create();
        var poi = await RoutePoi(h, "Phòng lab");
        await h.Database.ExecuteAsync($"UPDATE dbo.PoiProposals SET DiscardedAt = SYSDATETIMEOFFSET(), DiscardedByUserId = '{h.StaffId}' WHERE Id = '{poi.Id}';");
        Assert.Equal("ROUTE_HAS_RETIRED_POI", (await Assert.ThrowsAsync<ConflictException>(() => h.CreateTour(h.Start.AddDays(2)))).Code);
    }

    [SchemaV11Fact]
    public async Task ATourCreatedBefore_StillGoesReady_AndShowsTheWarning()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        var poi = await RoutePoi(h, "Thư viện");
        await h.Send(new RetirePoiProposalCommand(h.StaffId, poi.Id, new(Guid.NewGuid(), poi.RowVersion)));
        await h.AddAcceptedRow();

        var detail = await h.Detail();
        Assert.Equal(["Thư viện"], detail.RouteRevision!.RetiredPoiNames);
        Assert.True(detail.Permissions.CanMarkReady);
        Assert.Empty(detail.Permissions.ReadyBlockers!);
        await h.Ready(new(Guid.NewGuid(), detail.Tour.RowVersion));
        Assert.Equal("READY", (await h.Detail()).Tour.State);
    }

    [SchemaV11Fact]
    public async Task ARouteSavedBeforeNarrationApproval_TakesNoNewTour_UntilResaved_AndKeepsItsTestRun()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        // A revision saved before ADR-0060 pinned no approved narration on its stops.
        await h.Database.ExecuteAsync($"UPDATE dbo.RouteRevisionStops SET NarrationRevisionId = NULL WHERE RouteRevisionId = '{h.Route.RevisionId}';");
        var refused = await Assert.ThrowsAsync<ConflictException>(() => h.CreateTour(h.Start.AddDays(2)));
        Assert.Equal("ROUTE_NARRATION_NOT_APPROVED", refused.Code);
        Assert.Equal("Tuyến này được lưu trước khi có bước duyệt thuyết minh. Lưu lại tuyến để dùng thuyết minh đã duyệt.", refused.Message);
        Assert.Equal("ROUTE_NARRATION_NOT_APPROVED", (await Assert.ThrowsAsync<ConflictException>(() => h.CreateQuickTour(Reason))).Code);
        Assert.True((await h.Send(new GetRouteRevisionQuery(h.Route.RouteId, null, false))).NarrationNotApproved);

        // The Tour made before still goes READY and says what its route lacks.
        await h.AddAcceptedRow();
        var detail = await h.Detail();
        Assert.True(detail.RouteRevision!.NarrationNotApproved);
        Assert.True(detail.Permissions.CanMarkReady);
        await h.Ready(new(Guid.NewGuid(), detail.Tour.RowVersion));
        Assert.Equal("READY", (await h.Detail()).Tour.State);

        // Saving the route again with only a new name pins approved narration and keeps the test run.
        var stops = h.Route.Stops.Select(stop => new RouteRevisionStopInput(stop.PoiRevisionId, stop.DwellSeconds, stop.HeadSteps)).ToList();
        var resaved = await h.Send(new SaveRouteRevisionCommand(h.StaffId, h.Route.RouteId, new(Guid.NewGuid(), h.Route.RevisionNumber,
            "Tuyến READY (lưu lại)", null, h.Route.MapVersionId, h.Route.StartX, h.Route.StartY, h.Route.StartYaw, h.Route.EndMode,
            h.Route.EndX, h.Route.EndY, h.Route.EndYaw, stops)));
        Assert.False(resaved.NarrationNotApproved);
        Assert.Equal("PASS", resaved.VerificationStatus);
        await h.Send(new SubmitRouteRevisionCommand(h.StaffId, resaved.RouteId, resaved.RevisionId, new(Guid.NewGuid(), resaved.RevisionNumber)));
        await h.Send(new CreateTourCommand(h.StaffId, new(Guid.NewGuid(), new("Tour sau khi lưu lại", null, resaved.RevisionId,
            TourReadySqlTests.Robot, h.OperatorId, h.Start.AddDays(2), null, 20))));
        await using var db = h.Context();
        Assert.Equal(2, await db.Tours.CountAsync());
    }

    [SchemaV11Fact]
    public async Task ARetiredPoi_SaysWhoRetiredItAndWhen()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        await h.Database.ExecuteAsync($"UPDATE dbo.Users SET FullName = N'Staff An' WHERE Id = '{h.StaffId}';");
        var poi = await RoutePoi(h, "Thư viện");
        Assert.Null(poi.RetiredBy);
        await h.Send(new RetirePoiProposalCommand(h.StaffId, poi.Id, new(Guid.NewGuid(), poi.RowVersion)));

        var view = await h.Send(new GetPoiProposalQuery(poi.Id));
        await using var db = h.Context();
        var row = await db.PoiProposals.AsNoTracking().SingleAsync(item => item.Id == poi.Id);
        Assert.Equal(new(h.StaffId, "Staff An", row.RetiredAt!.Value), view.RetiredBy);
        Assert.Equal(view.RetiredBy, (await h.Send(new ListPoiProposalsQuery(null))).Single(item => item.Id == poi.Id).RetiredBy);
    }

    [SchemaV11Fact]
    public async Task ARouteClosedForNewTours_SaysWhoClosedIt()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        await h.Database.ExecuteAsync($"UPDATE dbo.Users SET FullName = N'Staff An' WHERE Id = '{h.StaffId}';");
        Assert.Null((await h.Send(new GetRouteRevisionQuery(h.Route.RouteId, null, false))).DeactivatedBy);
        await h.Send(new SetVersionedRouteAvailabilityCommand(h.StaffId, h.Route.RouteId, false, new(Guid.NewGuid(), h.Route.RowVersion)));
        var closed = await h.Send(new GetRouteRevisionQuery(h.Route.RouteId, null, false));
        Assert.Equal((h.StaffId, "Staff An"), (closed.DeactivatedBy!.UserId, closed.DeactivatedBy.Name));
    }

    [SchemaV11Fact]
    public async Task TourDetail_NamesWhoMarkedReady_AndAfterAReopenTheNewestOne()
    {
        // Any Staff marks READY or reopens; only the Operator starts, so the Operator reads who prepared the Tour.
        await using var h = await TourReadySqlTests.Harness.Create();
        await h.Database.ExecuteAsync($"UPDATE dbo.Users SET FullName = N'Staff A' WHERE Id = '{h.StaffId}'; UPDATE dbo.Users SET FullName = N'Operator B' WHERE Id = '{h.OperatorId}';");
        await h.AddAcceptedRow();
        Assert.Null((await h.Detail()).ReadyBy);

        await h.Ready(new(Guid.NewGuid(), await h.Version()));
        var detail = await h.Detail();
        Assert.Equal((h.StaffId, "Staff A"), (detail.ReadyBy!.UserId, detail.ReadyBy.Name));
        Assert.Null(detail.LastReopenedBy);

        await h.Reopen(new(Guid.NewGuid(), await h.Version(), "Đổi danh sách."));
        detail = await h.Detail();
        Assert.Null(detail.ReadyBy);
        Assert.Equal("Staff A", detail.LastReopenedBy!.Name);

        await h.Send(new MarkTourReadyCommand(h.TourId, h.OperatorId, new(Guid.NewGuid(), await h.Version())));
        detail = await h.Detail();
        Assert.Equal((h.OperatorId, "Operator B"), (detail.ReadyBy!.UserId, detail.ReadyBy.Name));
        Assert.Equal("Staff A", detail.LastReopenedBy!.Name);
        Assert.True(detail.ReadyBy.At > detail.LastReopenedBy.At);
    }

    /// <summary>The POI behind the named stop of the harness route, as its current view.</summary>
    internal static async Task<PoiProposalView> RoutePoi(TourReadySqlTests.Harness h, string name)
    {
        var stop = h.Route.Stops.Single(item => item.Name == name);
        return await h.Send(new GetPoiProposalQuery(stop.PoiProposalId!.Value));
    }
}
