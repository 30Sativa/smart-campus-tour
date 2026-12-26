using System.Globalization;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using SmartCampus.Application.Features.Infrastructure.Models;

namespace SmartCampus.Infrastructure.Monitoring;

internal static class HostSystemMetricsReader
{
    private static (long Idle, long Total)? lastCpuSample;
    private static readonly object CpuLock = new();

    public static HostSystemMetrics Unavailable() => new(
        "unknown", "unknown", "unknown", Environment.ProcessorCount, null, null, null,
        new HostDiskMetrics("/", "unknown", 0, 0, 0, 0, "UNAVAILABLE"), [], null, "UNAVAILABLE");

    public static HostSystemMetrics Collect(Func<string, Func<double?>, double?, double?> guardNullableDouble,
        Func<string, Func<double[]?>, double[]?, double[]?> guardLoad,
        Func<string, Func<HostMemoryMetrics?>, HostMemoryMetrics?, HostMemoryMetrics?> guardMemory,
        Func<string, Func<HostDiskMetrics>, HostDiskMetrics, HostDiskMetrics> guardDisk,
        Func<string, Func<IReadOnlyList<NetworkInterfaceMetrics>>, IReadOnlyList<NetworkInterfaceMetrics>, IReadOnlyList<NetworkInterfaceMetrics>> guardNetwork)
    {
        var cpuPercent = guardNullableDouble("cpu", ReadHostCpuPercent, null);
        var memory = guardMemory("memory", ReadMemory, null);
        var disk = guardDisk("disk", ReadDisk, new HostDiskMetrics("/", "unknown", 0, 0, 0, 0, "UNAVAILABLE"));
        var network = guardNetwork("network", ReadNetwork, []);

        var status = cpuPercent > 90 || memory?.UsedPercent > 95 || disk.UsedPercent > 95
            ? "WARNING"
            : "HEALTHY";

        return new HostSystemMetrics(
            Environment.MachineName,
            RuntimeInformation.OSDescription,
            RuntimeInformation.OSArchitecture.ToString(),
            Environment.ProcessorCount,
            cpuPercent,
            guardLoad("loadavg", ReadLoadAverages, null),
            memory,
            disk,
            network,
            guardNullableDouble("uptime", ReadUptimeSeconds, null),
            status);
    }

    private static double? ReadHostCpuPercent()
    {
        if (!File.Exists("/proc/stat")) return null;

        var line = File.ReadLines("/proc/stat").FirstOrDefault(l => l.StartsWith("cpu ", StringComparison.Ordinal));
        if (line is null) return null;

        var fields = line.Split(' ', StringSplitOptions.RemoveEmptyEntries).Skip(1)
            .Select(f => long.TryParse(f, NumberStyles.None, CultureInfo.InvariantCulture, out var v) ? v : 0)
            .ToArray();
        if (fields.Length < 5) return null;

        var idle = fields[3] + fields[4]; // idle + iowait
        var total = fields.Take(8).Sum();

        lock (CpuLock)
        {
            var previous = lastCpuSample;
            lastCpuSample = (idle, total);
            if (previous is null) return null;

            var totalDelta = total - previous.Value.Total;
            var idleDelta = idle - previous.Value.Idle;
            if (totalDelta <= 0) return null;

            return Math.Round(Math.Clamp((1.0 - (double)idleDelta / totalDelta) * 100.0, 0, 100), 1);
        }
    }

    private static double[]? ReadLoadAverages()
    {
        if (!File.Exists("/proc/loadavg")) return null;

        var parts = File.ReadAllText("/proc/loadavg").Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length >= 3
            && double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var l1)
            && double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var l5)
            && double.TryParse(parts[2], NumberStyles.Float, CultureInfo.InvariantCulture, out var l15))
        {
            return [l1, l5, l15];
        }

        return null;
    }

    private static double? ReadUptimeSeconds()
    {
        if (File.Exists("/proc/uptime"))
        {
            var parts = File.ReadAllText("/proc/uptime").Split(' ', StringSplitOptions.RemoveEmptyEntries);
            return parts.Length >= 1
                   && double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var uptime)
                ? Math.Round(uptime, 0)
                : null;
        }

        return RuntimeInformation.IsOSPlatform(OSPlatform.Windows)
            ? Math.Round(TimeSpan.FromMilliseconds(Environment.TickCount64).TotalSeconds, 0)
            : null;
    }

    private static HostMemoryMetrics? ReadMemory()
    {
        if (!File.Exists("/proc/meminfo")) return null;

        long total = 0, available = 0, free = 0, buffers = 0, cached = 0, swapFree = 0;
        long? swapTotal = null;

        foreach (var line in File.ReadLines("/proc/meminfo"))
        {
            var parts = line.Split(':', StringSplitOptions.TrimEntries);
            if (parts.Length != 2) continue;
            var valueText = parts[1].Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
            if (!long.TryParse(valueText, NumberStyles.None, CultureInfo.InvariantCulture, out var kb)) continue;

            var bytes = kb * 1024;
            switch (parts[0])
            {
                case "MemTotal": total = bytes; break;
                case "MemAvailable": available = bytes; break;
                case "MemFree": free = bytes; break;
                case "Buffers": buffers = bytes; break;
                case "Cached": cached = bytes; break;
                case "SwapTotal": swapTotal = bytes; break;
                case "SwapFree": swapFree = bytes; break;
            }
        }

        if (total <= 0) return null;
        if (available == 0) available = free + buffers + cached;

        var used = Math.Max(0, total - available);
        long? swapUsed = swapTotal > 0 ? Math.Max(0, swapTotal.Value - swapFree) : null;
        double? swapPercent = swapUsed.HasValue ? Math.Round((double)swapUsed.Value / swapTotal!.Value * 100.0, 1) : null;

        return new HostMemoryMetrics(
            total, available, used, Math.Round((double)used / total * 100.0, 1),
            swapTotal, swapUsed, swapPercent);
    }

    private static HostDiskMetrics ReadDisk()
    {
        var drives = DriveInfo.GetDrives()
            .Where(d => d.IsReady && (d.DriveType == DriveType.Fixed || d.DriveType == DriveType.Network))
            .ToArray();

        var primary = drives.FirstOrDefault(d => d.RootDirectory.FullName == "/"
                || d.RootDirectory.FullName.StartsWith("C:\\", StringComparison.OrdinalIgnoreCase))
            ?? drives.FirstOrDefault();

        if (primary is null || primary.TotalSize <= 0)
            return new HostDiskMetrics("/", "unknown", 0, 0, 0, 0, "UNAVAILABLE");

        var total = primary.TotalSize;
        var free = primary.AvailableFreeSpace;
        var used = Math.Max(0, total - free);
        var pct = Math.Round((double)used / total * 100.0, 1);
        var status = pct > 90 ? "DANGER" : pct > 80 ? "WARNING" : "HEALTHY";
        return new HostDiskMetrics(primary.Name, primary.DriveFormat, total, free, used, pct, status);
    }

    private static IReadOnlyList<NetworkInterfaceMetrics> ReadNetwork()
    {
        var results = new List<NetworkInterfaceMetrics>();
        foreach (var iface in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (iface.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;

            long received = 0, sent = 0;
            try
            {
                var stats = iface.GetIPStatistics();
                received = stats.BytesReceived;
                sent = stats.BytesSent;
            }
            catch (Exception ex) when (ex is NetworkInformationException or PlatformNotSupportedException)
            {
                // Statistics are not supported on this interface; counters stay 0.
            }

            results.Add(new NetworkInterfaceMetrics(
                iface.Name, iface.Description, iface.OperationalStatus.ToString(), received, sent));
        }

        return results;
    }
}
