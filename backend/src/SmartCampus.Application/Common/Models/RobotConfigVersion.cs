using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Common.Models;

/// <summary>
/// ADR-0104: the version a robot configuration write compares (<c>dbo.Robots.ConfigVersion</c>). Configuration
/// handlers raise it by one in the same UPDATE that checks it; telemetry never reads or writes it.
/// </summary>
public static class RobotConfigVersion
{
    public const string StaleCode = RowVersionToken.StaleCode;
    public const string StaleMessage = "Robot đã thay đổi. Tải lại rồi thử lại.";

    /// <summary>Rejects a write whose robot no longer has the configuration version the client opened.</summary>
    public static void EnsureCurrent(int current, int expected)
    {
        if (current != expected) throw Stale();
    }

    public static ConflictException Stale() => new(StaleMessage, StaleCode);
}
