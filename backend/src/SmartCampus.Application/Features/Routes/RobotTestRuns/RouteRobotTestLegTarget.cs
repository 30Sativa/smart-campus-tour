namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>One leg the robot drives in a route test run, before it is stored (ADR-0098).</summary>
public sealed record RouteRobotTestLegTarget(int LegIndex, string FromNode, string ToNode, decimal X, decimal Y, decimal Yaw)
{
    /// <summary>Leg 0 brings the robot from wherever it stands to S; it is not a route leg but must still arrive.</summary>
    public bool IsApproach => LegIndex == 0;
}
