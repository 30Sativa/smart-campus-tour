using System.Globalization;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// Records how long each disposable test database takes to build and drop, so CI can tell whether
/// cloning a prepared database would beat running the snapshot script per test. backend/scripts/verify
/// sets SMARTCAMPUS_TEST_DB_TIMING_FILE and prints the totals after the tests; without it nothing is written.
/// </summary>
internal static class TestDatabaseTiming
{
    private static readonly object Gate = new();
    private static readonly string? File = Environment.GetEnvironmentVariable("SMARTCAMPUS_TEST_DB_TIMING_FILE");

    /// <summary>One tab-separated line: phase, factory, snapshot, milliseconds of CREATE DATABASE, of the snapshot script, in all.</summary>
    public static void Setup(string factory, string snapshot, TimeSpan create, TimeSpan schema, TimeSpan total) =>
        Write($"setup\t{factory}\t{snapshot}\t{Ms(create)}\t{Ms(schema)}\t{Ms(total)}");

    public static void Drop(string factory, TimeSpan elapsed) => Write($"drop\t{factory}\t\t\t\t{Ms(elapsed)}");

    private static string Ms(TimeSpan value) => value.TotalMilliseconds.ToString("F0", CultureInfo.InvariantCulture);

    private static void Write(string line)
    {
        if (string.IsNullOrWhiteSpace(File)) return;
        lock (Gate) System.IO.File.AppendAllText(File, line + "\n");
    }
}
