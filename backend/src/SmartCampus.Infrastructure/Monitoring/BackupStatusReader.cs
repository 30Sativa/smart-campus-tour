using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Features.Infrastructure.Models;

namespace SmartCampus.Infrastructure.Monitoring;

internal static class BackupStatusReader
{
    public const string BackupStatePathKey = "Monitoring:BackupStatePath";

    public static BackupHealthMetrics Collect(
        IConfiguration? configuration,
        DateTimeOffset now,
        ILogger? logger)
    {
        var path = configuration?[BackupStatePathKey];
        if (string.IsNullOrWhiteSpace(path))
        {
            return new BackupHealthMetrics("UNKNOWN", null, null, null, null,
                "Chưa cấu hình đường dẫn bằng chứng sao lưu cho API (Monitoring:BackupStatePath); "
                + "không thể xác nhận bản sao lưu từ đây.");
        }

        string content;
        try
        {
            if (!File.Exists(path))
            {
                return new BackupHealthMetrics("UNKNOWN", null, null, null, null,
                    "API không thấy marker sao lưu (chưa mount, chưa có bản sao lưu nào hoặc sai đường dẫn).");
            }

            content = File.ReadAllText(path);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            logger?.LogWarning(ex, "Backup state marker could not be read.");
            return new BackupHealthMetrics("UNKNOWN", null, null, null, null,
                "API không đọc được marker sao lưu (thiếu quyền hoặc lỗi I/O).");
        }

        return BackupEvidence.Evaluate(content, now);
    }
}
