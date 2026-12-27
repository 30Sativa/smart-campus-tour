namespace SmartCampus.Application.Features.FleetHead.Models;

/// <summary>What the Operator asked for; only the fields of <see cref="Kind"/> are set.</summary>
public sealed record HeadCommandSpec(
    string Kind,
    int? PanSteps = null,
    int? TiltSteps = null,
    int? PanDir = null,
    int? TiltDir = null,
    double? PanDeg = null,
    double? TiltDeg = null,
    int? SweepDeg = null);
