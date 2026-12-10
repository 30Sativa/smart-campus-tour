using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.FleetSync;

/// <summary>
/// Shared connection-status evaluation across physical robot lists and technical diagnostics dashboards.
/// </summary>
public static class RobotConnectionStatusEvaluator
{
    public const string Unconfirmed = "UNCONFIRMED";
    public const string AwaitingData = "AWAITING_DATA";
    public const string Connected = "CONNECTED";
    public const string Disconnected = "DISCONNECTED";

    public static string Evaluate(
        Robot robot,
        FleetTelemetrySnapshot? latestTelemetry,
        DateTimeOffset now,
        FleetSyncSettings settings) =>
        robot.FirstAcceptedSyncAt is null
            ? Unconfirmed
            : latestTelemetry is null
                ? AwaitingData
                : latestTelemetry.ReceivedAt >= now - settings.SyncFreshness
                    ? Connected
                    : Disconnected;
}
