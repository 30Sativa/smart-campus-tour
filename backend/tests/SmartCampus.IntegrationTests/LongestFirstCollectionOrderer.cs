using System.Text.Json;
using Xunit.Abstractions;

[assembly: TestCollectionOrderer(
    "SmartCampus.IntegrationTests.LongestFirstCollectionOrderer", "SmartCampus.IntegrationTests")]

namespace SmartCampus.IntegrationTests;

/// <summary>
/// Starts the longest test classes first, so a long class never begins last and stretches a CI job
/// (InvitationEndpointTests did: it started 2 min in and its job ran 1.5 min after the others).
/// xUnit runs one class at a time per thread; the seconds are the measured ones in
/// backend/tests/sql-shards.json. Classes it does not list keep xUnit's order, after the listed ones.
/// Only the order changes: every test still runs, and its result does not depend on the order.
/// </summary>
public sealed class LongestFirstCollectionOrderer : ITestCollectionOrderer
{
    private const string Prefix = "Test collection for SmartCampus.IntegrationTests.";

    private static readonly Lazy<IReadOnlyDictionary<string, double>> Seconds = new(Load);

    public IEnumerable<ITestCollection> OrderTestCollections(IEnumerable<ITestCollection> testCollections) =>
        testCollections.OrderByDescending(SecondsOf); // stable: unlisted classes keep their order

    private static double SecondsOf(ITestCollection collection) =>
        collection.DisplayName.StartsWith(Prefix, StringComparison.Ordinal)
        && Seconds.Value.TryGetValue(collection.DisplayName[Prefix.Length..], out var seconds) ? seconds : 0;

    private static IReadOnlyDictionary<string, double> Load()
    {
        var path = Path.Combine(AppContext.BaseDirectory, "sql-shards.json");
        if (!File.Exists(path)) return new Dictionary<string, double>();
        using var document = JsonDocument.Parse(File.ReadAllText(path));
        var seconds = new Dictionary<string, double>(StringComparer.Ordinal);
        foreach (var shard in document.RootElement.GetProperty("shards").EnumerateObject())
            foreach (var testClass in shard.Value.EnumerateObject())
                seconds[testClass.Name] = testClass.Value.GetDouble();
        return seconds;
    }
}
