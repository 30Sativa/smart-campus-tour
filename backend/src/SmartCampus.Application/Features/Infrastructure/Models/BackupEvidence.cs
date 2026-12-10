using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

/// <summary>
/// Evaluates the state marker written by backend/deploy/backup-sqlserver.sh, which is
/// only written after RESTORE VERIFYONLY and SHA-256 checks. Format (tab separated):
/// timestamp (yyyyMMddTHHmmssZ), target, size bytes, sha256.
/// </summary>
public static class BackupEvidence
{
    public const double StaleAfterHours = 26;

    public static BackupHealthMetrics Evaluate(string? content, DateTimeOffset now)
    {
        if (string.IsNullOrWhiteSpace(content))
        {
            return new BackupHealthMetrics("INVALID", null, null, null, null,
                "Marker sao lưu rỗng; không dùng làm bằng chứng.");
        }

        var parts = content.Trim().Split('\t', StringSplitOptions.TrimEntries);
        if (parts.Length != 4
            || !DateTimeOffset.TryParseExact(parts[0], "yyyyMMdd'T'HHmmss'Z'",
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal,
                out var at)
            || !long.TryParse(parts[2], System.Globalization.NumberStyles.None,
                System.Globalization.CultureInfo.InvariantCulture, out var size) || size <= 0
            || parts[3].Length != 64 || !parts[3].All(Uri.IsHexDigit)
            || string.IsNullOrWhiteSpace(parts[1]))
        {
            return new BackupHealthMetrics("INVALID", null, null, null, null,
                "Marker sao lưu không đúng định dạng đã xác minh; không dùng làm bằng chứng.");
        }

        var age = (now - at).TotalHours;
        if (age < -0.1)
        {
            return new BackupHealthMetrics("INVALID", null, null, null, null,
                "Thời điểm sao lưu nằm trong tương lai; marker không đáng tin.");
        }

        age = Math.Max(0, age);
        var stale = age > StaleAfterHours;
        return new BackupHealthMetrics(
            stale ? "STALE" : "HEALTHY",
            at.ToString("O", System.Globalization.CultureInfo.InvariantCulture),
            Math.Round(age, 1),
            parts[1],
            size,
            stale
                ? "Bản sao lưu đã xác minh gần nhất quá 26 giờ."
                : "Bản sao lưu gần nhất đã qua RESTORE VERIFYONLY và kiểm tra SHA-256.");
    }
}
