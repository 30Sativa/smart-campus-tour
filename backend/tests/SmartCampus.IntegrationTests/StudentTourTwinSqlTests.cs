using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentRobotPosition;
using SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourView;
using SmartCampus.Infrastructure.Persistence.Repositories;
using static SmartCampus.IntegrationTests.TourHappyPathSqlTests;
using World = SmartCampus.IntegrationTests.TourStartPreflightSqlTests.World;

namespace SmartCampus.IntegrationTests;

/// <summary>ADR-0091: what the Viewer Twin reads on SQL — stop poses and the map key of the running route revision.</summary>
public sealed class StudentTourTwinSqlTests
{
    [SchemaV11Fact]
    public async Task View_CarriesEachStopPose_AndTheMapKeyOfTheRouteRevision()
    {
        await using var w = await World.Create(enabled: true);
        await Start(w);
        var token = await TourVideoModeSqlTests.Session(w, await w.AddAcceptedViewer("ana"));

        await using var db = w.H.Context();
        var mapKey = await db.RouteRevisions.AsNoTracking().Where(r => r.Id == w.H.Route.RevisionId)
            .Select(r => r.MapVersion.MapKey).SingleAsync();
        var poses = await db.RouteRevisionStops.AsNoTracking().Where(s => s.RouteRevisionId == w.H.Route.RevisionId)
            .OrderBy(s => s.StopOrder).Select(s => new StudentTourPosition(s.X, s.Y, s.Yaw)).ToListAsync();

        var view = await w.H.Send(new GetStudentTourViewQuery(w.H.TourId, token));

        Assert.Equal(mapKey, view.MapKey);
        Assert.NotEmpty(poses);
        Assert.Equal(poses, view.Stops.Select(s => s.Position));
    }

    [SchemaV11Fact]
    public async Task RobotPosition_IsTheTourRobotOnly_WhileRunning_AndRefusesASessionOfAnotherTour()
    {
        await using var w = await World.Create(enabled: true);
        var token = await TourVideoModeSqlTests.Session(w, await w.AddAcceptedViewer("ana"));
        var store = w.H.Service<IFleetTelemetryStore>();
        await Pose(store, w, TourReadySqlTests.Robot, 3.5);
        await Pose(store, w, "amr_other", 99); // another robot is never shown

        Assert.Null(await w.H.Send(new GetStudentRobotPositionQuery(w.H.TourId, token))); // READY

        await Start(w);
        await Pose(store, w, TourReadySqlTests.Robot, 3.5);
        var position = await w.H.Send(new GetStudentRobotPositionQuery(w.H.TourId, token));
        Assert.Equal((3.5, 1.25, false), (position!.X, position.Y, position.Stale));
        await Assert.ThrowsAsync<UnauthorizedException>(() =>
            w.H.Send(new GetStudentRobotPositionQuery(w.OtherTourId, token)));

        await w.H.Database.ExecuteAsync(
            $"UPDATE dbo.Tours SET State = 'COMPLETED', EndedAt = SYSDATETIMEOFFSET() WHERE Id = '{w.H.TourId}';");
        await using var db = w.H.Context();
        Assert.Null(await new EfStudentRobotPositionReader(db).FindRunningTourRobotCodeAsync(w.H.TourId, default));
    }

    private static async Task Pose(IFleetTelemetryStore store, World w, string robot, double x)
    {
        var now = w.Clock.GetUtcNow();
        var latest = store.GetLatest().FirstOrDefault(item => item.Robot.RobotCode == robot);
        var report = new FleetTelemetryReport(robot, latest?.Report.StreamId ?? Guid.NewGuid(), (latest?.Report.Seq ?? 0) + 1, now,
            latest?.Report.MapKey ?? "pilot", latest?.Report.FrameId ?? "map", new FleetPose(x, 1.25, 0.3, now), "IDLE", null,
            true, true, null, 80);
        await store.ApplyAsync(new(new(robot, "PHYSICAL", null, false, report.MapKey, report.FrameId), report, now), default);
    }
}
