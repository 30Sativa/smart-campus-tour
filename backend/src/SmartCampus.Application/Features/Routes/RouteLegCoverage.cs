namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// ADR-0065 test-run coverage of a route whose Viewers vote for the next POI. The first POI is fixed, the others come in
/// any order. One PASS run that names a valid order (every POI once, first POI first) passes the route.
/// </summary>
public static class RouteLegCoverage
{
    public const string Pass = "PASS";
    public const string Fail = "FAIL";
    public const string NotTested = "NOT_TESTED";
    public const string LegsIncomplete = "LEGS_INCOMPLETE";

    /// <summary>
    /// One full run: start → each POI → end, stopCount + 1 legs. A voting route is no longer tested pair by pair (n(n-1)+1
    /// legs, 91 for 10 POIs): one PASS run that visits every POI is enough, the Nav2 path between two POIs being the
    /// robot's own planning. This list is what the web shows as the run to drive.
    /// </summary>
    public static IReadOnlyList<RouteLeg> RequiredLegs(int stopCount) =>
        LegsOf(Enumerable.Range(1, Math.Max(stopCount, 0)).ToArray());

    /// <summary>The legs one run drove: start → each stop in the driven order → end.</summary>
    public static IReadOnlyList<RouteLeg> LegsOf(IReadOnlyList<int> order)
    {
        if (order.Count == 0) return [];
        var legs = new List<RouteLeg>(order.Count + 1) { new(null, order[0]) };
        for (var index = 1; index < order.Count; index++) legs.Add(new(order[index - 1], order[index]));
        legs.Add(new(order[^1], null));
        return legs;
    }

    /// <summary>
    /// Null when <paramref name="order"/> is a valid driven order for <paramref name="stopCount"/> POIs: it starts with
    /// the first POI and names every POI exactly once. Otherwise the Vietnamese reason.
    /// </summary>
    public static string? OrderProblem(int stopCount, IReadOnlyList<int>? order)
    {
        if (order is null || order.Count == 0) return "Cần ghi thứ tự các điểm dừng robot đã đi trong lần chạy thử này.";
        if (order.Any(stop => stop < 1 || stop > stopCount)) return "Thứ tự đã đi có điểm dừng không thuộc phiên bản tuyến này.";
        if (order.Distinct().Count() != order.Count) return "Mỗi điểm dừng chỉ được ghi một lần trong thứ tự đã đi.";
        if (order.Count != stopCount) return "Thứ tự đã đi phải gồm đủ mọi điểm dừng của tuyến.";
        if (order[0] != 1) return "Lần chạy thử phải bắt đầu tại điểm dừng đầu tiên của tuyến.";
        return null;
    }

    /// <summary>
    /// The newest run is FAIL → FAIL. Otherwise the PASS runs since the newest FAIL cover every leg → PASS, or not yet →
    /// LEGS_INCOMPLETE. No run → NOT_TESTED. A run without a valid order covers no leg.
    /// </summary>
    public static RouteCoverageResult Evaluate(int stopCount, IReadOnlyList<RouteCoverageRun> runsOldestFirst)
    {
        var required = RequiredLegs(stopCount);
        if (runsOldestFirst.Count == 0) return new(NotTested, null, required, required);
        var newest = runsOldestFirst[^1];
        if (newest.ResultCode == Fail) return new(Fail, newest.Id, required, required);
        var lastFail = -1;
        for (var index = 0; index < runsOldestFirst.Count; index++)
            if (runsOldestFirst[index].ResultCode == Fail) lastFail = index;
        Guid? effective = null;
        var complete = false;
        for (var index = lastFail + 1; index < runsOldestFirst.Count; index++)
        {
            var run = runsOldestFirst[index];
            if (run.ResultCode != Pass) continue;
            effective = run.Id;
            // One PASS run with a valid order (every POI once, first POI first) is the whole test.
            if (run.Order is { } order && OrderProblem(stopCount, order) is null) complete = true;
        }
        return new(complete ? Pass : LegsIncomplete, effective, required, complete ? Array.Empty<RouteLeg>() : required);
    }
}
