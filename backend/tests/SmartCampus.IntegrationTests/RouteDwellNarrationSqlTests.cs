using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes.Commands.SaveRouteRevision;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0076 addendum: saving a route refuses a stop whose dwell is shorter than the estimated length of the approved
/// narration it would snapshot (ceil(characters / Routes:NarrationCharsPerSecond, 10 by default)).
/// </summary>
public sealed class RouteDwellNarrationSqlTests
{
    [SchemaV11Fact]
    public async Task AStopShorterThanItsNarration_IsRefusedAtSave_AndAnEqualDwellSaves()
    {
        await using var h = await TourReadySqlTests.Harness.Create();
        var route = await h.Send(new GetRouteRevisionQuery(h.Route.RouteId, null, false));
        var first = route.Stops.OrderBy(stop => stop.StopOrder).First();
        // 301 characters: 31 s of narration.
        await NarrationSeed.ApproveAsync(h.Send, h.StaffId, h.OperatorId, first.PoiProposalId!.Value, new string('a', 301));

        SaveRouteRevisionCommand Save(int firstDwell) => new(h.StaffId, route.RouteId, new(Guid.NewGuid(), route.RevisionNumber,
            route.Name, route.Description, route.MapVersionId, route.StartX, route.StartY, route.StartYaw, route.EndMode,
            route.EndX, route.EndY, route.EndYaw, route.Stops.OrderBy(stop => stop.StopOrder)
                .Select(stop => new RouteRevisionStopInput(stop.PoiRevisionId,
                    stop.Id == first.Id ? firstDwell : stop.DwellSeconds, stop.HeadSteps)).ToArray()));

        var refused = await Assert.ThrowsAsync<ConflictException>(() => h.Send(Save(30)));
        Assert.Equal(SaveRouteRevisionHandler.DwellShorterThanNarrationCode, refused.Code);
        Assert.Contains(first.Name, refused.Message);
        Assert.Contains("30 giây", refused.Message);
        Assert.Contains("31 giây", refused.Message);
        Assert.Equal(route.RevisionNumber, (await h.Send(new GetRouteRevisionQuery(h.Route.RouteId, null, false))).RevisionNumber);

        var saved = await h.Send(Save(31));
        Assert.Equal(31, saved.Stops.Single(stop => stop.StopOrder == first.StopOrder).DwellSeconds);
    }
}
