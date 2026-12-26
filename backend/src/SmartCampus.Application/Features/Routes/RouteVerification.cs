using System.Text.Json;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// The applied test result of one revision from the runs recorded on any save with the same path (ADR-0023 addendum).
/// A fixed route takes the newest run; a voting route needs its legs covered (ADR-0065), unless the newest run is a robot run
/// (ADR-0098): the robot drove the whole default order and the machine measured every arrival, so its PASS is the route's.
/// </summary>
internal static class RouteVerification
{
    public const string StartName = "Điểm bắt đầu";
    public const string EndName = "Điểm kết thúc";

    /// <summary>A run with the stops of the revision it was recorded on; their StopOrders line up across saves of one path.</summary>
    public sealed record Run(RouteTestRun Record, IReadOnlyList<RouteRevisionStop> RevisionStops);

    public sealed record Result(string Status, RouteTestRun? Effective, RouteLegCoverageView? LegCoverage);

    /// <param name="runsOldestFirst">Only runs on the same path as <paramref name="revision"/>.</param>
    public static Result Evaluate(RouteRevision revision, IReadOnlyList<RouteRevisionStop> stops, IReadOnlyList<Run> runsOldestFirst)
    {
        if (!revision.ViewerChoosesNextStop)
        {
            var last = runsOldestFirst.Count == 0 ? null : runsOldestFirst[^1].Record;
            return new(last?.ResultCode ?? RouteLegCoverage.NotTested, last, null);
        }
        // ADR-0098: no leg matrix for a robot run; it drove the one full run the coverage asks for (start, every POI in the
        // default order, back to the start). The old manual runs keep the coverage rule below.
        if (runsOldestFirst.Count > 0 && runsOldestFirst[^1].Record is { VerificationMethod: RouteVerificationMethods.RobotRun } robotRun)
        {
            var legs = RouteLegCoverage.RequiredLegs(stops.Count).Count;
            return new(robotRun.ResultCode, robotRun, new RouteLegCoverageView(legs, legs, []));
        }
        var coverage = RouteLegCoverage.Evaluate(stops.Count, runsOldestFirst
            .Select(run => new RouteCoverageRun(run.Record.Id, run.Record.ResultCode, OrderOf(run))).ToArray());
        var byOrder = stops.ToDictionary(stop => stop.StopOrder);
        var view = new RouteLegCoverageView(coverage.Required.Count, coverage.Required.Count - coverage.Missing.Count,
            coverage.Missing.Select(leg => new RouteMissingLegView(
                leg.From is { } from ? byOrder[from].Id : null, leg.From is { } fromName ? byOrder[fromName].Name : StartName,
                leg.To is { } to ? byOrder[to].Id : null, leg.To is { } toName ? byOrder[toName].Name : EndName)).ToArray());
        return new(coverage.Status, runsOldestFirst.Select(run => run.Record).SingleOrDefault(run => run.Id == coverage.EffectiveRunId), view);
    }

    /// <summary>
    /// ADR-0098: a POI the revision pins has moved since (<see cref="RoutePoiStatus.MovedCode"/>), so its PASS no longer applies:
    /// the revision reads NOT_TESTED until a new revision on the moved POI is tested.
    /// </summary>
    public static Result WithPoiChanges(Result applied, bool anyPoiMoved) =>
        anyPoiMoved && applied.Status == RouteLegCoverage.Pass ? new(RouteLegCoverage.NotTested, null, applied.LegCoverage) : applied;

    /// <summary>The matching runs of a route, each with the stops of its own revision, oldest first.</summary>
    public static IReadOnlyList<Run> RunsOnPath(IEnumerable<RouteTestRun> routeRuns, RouteNavigationConfiguration path) =>
        routeRuns.Where(run => run.RouteRevision is not null && RouteNavigationConfigurationFactory.SameNavigation(
                RouteNavigationConfigurationFactory.FromRevision(run.RouteRevision, run.RouteRevision.RouteRevisionStops.ToArray()), path))
            .OrderBy(run => run.CheckedAt).ThenBy(run => run.Id)
            .Select(run => new Run(run, run.RouteRevision.RouteRevisionStops.ToArray())).ToArray();

    public static string? WriteTraversed(IReadOnlyList<Guid>? stopIds, IReadOnlyList<RouteRevisionStop> runStops)
    {
        if (stopIds is null) return null;
        var json = JsonSerializer.Serialize(stopIds);
        if (json.Length <= 1000) return json;
        // The existing NVARCHAR(1000) holds all 100 route stops as ordinals. Resolve them against the run's own
        // immutable revision, never the current save. Keep old GUID arrays readable and the HTTP API unchanged.
        var orderById = runStops.ToDictionary(stop => stop.Id, stop => stop.StopOrder);
        return JsonSerializer.Serialize(new { stopOrders = stopIds.Select(id => orderById[id]).ToArray() });
    }

    public static IReadOnlyList<Guid>? ReadTraversed(string? json, IEnumerable<RouteRevisionStop> runStops)
    {
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            using var document = JsonDocument.Parse(json);
            if (document.RootElement.ValueKind == JsonValueKind.Array) return JsonSerializer.Deserialize<Guid[]>(json);
            if (document.RootElement.ValueKind != JsonValueKind.Object ||
                !document.RootElement.TryGetProperty("stopOrders", out var element)) return null;
            var order = element.Deserialize<int[]>();
            if (order is null) return null;
            var byOrder = runStops.ToDictionary(stop => stop.StopOrder, stop => stop.Id);
            return order.All(byOrder.ContainsKey) ? order.Select(value => byOrder[value]).ToArray() : null;
        }
        catch (JsonException) { return null; }
    }

    /// <summary>The driven steps named from the run's own revision stops; null on a fixed route.</summary>
    public static IReadOnlyList<RouteTestRunStopView>? TraversedStops(string? json, IEnumerable<RouteRevisionStop> runStops)
    {
        var stops = runStops.ToArray();
        if (ReadTraversed(json, stops) is not { } ids) return null;
        var byId = stops.ToDictionary(stop => stop.Id);
        return ids.Select(id => byId.TryGetValue(id, out var stop)
            ? new RouteTestRunStopView(id, stop.StopOrder, stop.Name, stop.PoiProposalRevisionId)
            : new RouteTestRunStopView(id, null, null, null)).ToArray();
    }

    private static IReadOnlyList<int>? OrderOf(Run run)
    {
        if (ReadTraversed(run.Record.TraversedStopIdsJson, run.RevisionStops) is not { } ids) return null;
        var orderById = run.RevisionStops.ToDictionary(stop => stop.Id, stop => stop.StopOrder);
        // An id outside the run's revision makes the order invalid, so it covers nothing.
        return ids.Select(id => orderById.TryGetValue(id, out var order) ? order : 0).ToArray();
    }
}
