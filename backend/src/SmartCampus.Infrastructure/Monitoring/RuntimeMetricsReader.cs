using System.Diagnostics;
using System.Runtime.InteropServices;
using SmartCampus.Application.Features.Infrastructure.Models;

namespace SmartCampus.Infrastructure.Monitoring;

internal static class RuntimeMetricsReader
{
    private static readonly DateTime ProcessStartTime = Process.GetCurrentProcess().StartTime.ToUniversalTime();

    public static BackendRuntimeMetrics Collect(DateTimeOffset now)
    {
        using var process = Process.GetCurrentProcess();
        var uptime = Math.Max(0, (now.UtcDateTime - ProcessStartTime).TotalSeconds);
        var envName = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") ?? "Production";

        return new BackendRuntimeMetrics(
            RuntimeInformation.FrameworkDescription,
            envName,
            Math.Round(uptime, 0),
            process.WorkingSet64,
            GC.GetTotalMemory(false),
            ThreadPool.ThreadCount);
    }
}
