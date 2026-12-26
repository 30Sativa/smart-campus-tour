namespace SmartCampus.Application.Features.FleetHead.Models;

/// <summary>Wire values of <c>head.state</c>, mapped from stm32_bridge <c>head/state</c>.</summary>
public static class HeadStates
{
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
        { "OFF", "IDLE", "MOVING", "HOMING", "NO_REFERENCE", "UNKNOWN" };
}
