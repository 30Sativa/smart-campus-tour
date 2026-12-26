using System.Diagnostics;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Monitoring;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Infrastructure.Models;

namespace SmartCampus.Infrastructure.Monitoring;

/// <summary>
/// Read-only collector. Every section is measured independently; a failure in one
/// section is reported as that section's own unavailable state and never fabricated
/// or allowed to break the others. Metrics a platform cannot provide are null.
/// </summary>
public sealed class InfrastructureMetricsCollector(
    IDatabaseHealthChecker databaseHealthChecker,
    TimeProvider clock,
    IConfiguration? configuration = null,
    ILogger<InfrastructureMetricsCollector>? logger = null) : IInfrastructureMetricsCollector
{
    public const string BackupStatePathKey = BackupStatusReader.BackupStatePathKey;

    public async Task<InfrastructureHealthDto> CollectAsync(CancellationToken cancellationToken)
    {
        var now = clock.GetUtcNow();

        var host = Guard("host", () => HostSystemMetricsReader.Collect(Guard, Guard, Guard, Guard, Guard), HostSystemMetricsReader.Unavailable());
        var runtime = Guard("runtime", () => RuntimeMetricsReader.Collect(now), new BackendRuntimeMetrics("unknown", "unknown", 0, 0, 0, 0));
        var database = await CollectDatabaseMetricsAsync(cancellationToken);
        var docker = CollectDockerMetrics();
        var backup = Guard("backup", () => BackupStatusReader.Collect(configuration, now, logger),
            new BackupHealthMetrics("UNKNOWN", null, null, null, null, "Không đọc được bằng chứng sao lưu."));

        return new InfrastructureHealthDto(now, host, runtime, database, docker, backup);
    }

    private T Guard<T>(string section, Func<T> collect, T fallback)
    {
        try
        {
            return collect();
        }
        catch (Exception ex)
        {
            logger?.LogWarning(ex, "Infrastructure section {Section} could not be collected.", section);
            return fallback;
        }
    }

    private async Task<DatabaseHealthMetrics> CollectDatabaseMetricsAsync(CancellationToken cancellationToken)
    {
        const string fallbackProvider = "Microsoft.EntityFrameworkCore.SqlServer";
        var sw = Stopwatch.StartNew();
        try
        {
            using var cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            cts.CancelAfter(TimeSpan.FromSeconds(3));
            var canConnect = await databaseHealthChecker.CanConnectAsync(cts.Token);
            sw.Stop();

            return new DatabaseHealthMetrics(
                canConnect ? "ONLINE" : "UNAVAILABLE",
                canConnect,
                canConnect ? Math.Round(sw.Elapsed.TotalMilliseconds, 1) : null,
                databaseHealthChecker.ProviderName ?? fallbackProvider,
                canConnect ? null : "Could not connect to database server.");
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger?.LogWarning(ex, "Database connectivity check failed.");
            // Never return the raw exception text: it may contain server names or connection details.
            return new DatabaseHealthMetrics("UNAVAILABLE", false, null, fallbackProvider,
                "Database connectivity check failed or timed out.");
        }
    }

    // The API runs in a hardened container (read-only root, cap_drop ALL) with no Docker
    // socket by design (backend/docker-compose.yml). Container health is covered by host-side checks.
    private static DockerStackMetrics CollectDockerMetrics() => new(
        "NOT_MONITORED",
        "API chạy trong container không có Docker socket (chủ ý, vì lý do bảo mật). "
        + "Trạng thái container do host-check của máy chủ theo dõi, không hiển thị tại đây.",
        0, 0, 0, []);
}
