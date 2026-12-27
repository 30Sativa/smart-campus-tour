namespace SmartCampus.Application.Features.FleetHead.Models;

/// <summary>Wire values of <c>kind</c> in docs/contracts/fleet-head/v1.</summary>
public static class HeadCommandKinds
{
    public const string Step = "STEP";
    public const string Jog = "JOG";
    public const string Stop = "STOP";
    public const string Angle = "ANGLE";
    /// <summary>
    /// Automatic look-around: the robot turns PAN left, then right, then back to where it started; optional
    /// <c>sweepDeg</c> per side, otherwise the robot's default (135°).
    /// </summary>
    public const string Sweep = "SWEEP";
    /// <summary>
    /// Re-home against the mechanical stops (stm32_bridge <c>head/set</c> MODE_HOME): PAN and TILT find their stop, then
    /// return to 0/0. About 15 s. Also allowed while the Tour is READY, so Staff can align the head before Start.
    /// </summary>
    public const string Home = "HOME";

    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal) { Step, Jog, Stop, Angle, Sweep, Home };
}
