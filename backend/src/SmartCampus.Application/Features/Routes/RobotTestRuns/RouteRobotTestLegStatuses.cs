namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>Stored values of <c>RouteRobotTestLegs.Status</c> (ADR-0098).</summary>
public static class RouteRobotTestLegStatuses
{
    public const string Pending = "Pending";
    public const string Running = "Running";
    public const string Arrived = "Arrived";
    public const string Deviated = "Deviated";
    public const string Failed = "Failed";

    public static bool IsOpen(string status) => status is Pending or Running;
}
