namespace SmartCampus.IntegrationTests.Architecture;

internal static class Rule
{
    /// <summary>Fails with every violation on its own line; xUnit shortens a collection it prints itself.</summary>
    public static void HasNoViolation(IEnumerable<string> violations)
    {
        var found = violations.Order(StringComparer.Ordinal).ToArray();
        Assert.True(found.Length == 0, $"{found.Length} violation(s):{Environment.NewLine}{string.Join(Environment.NewLine, found)}");
    }
}
