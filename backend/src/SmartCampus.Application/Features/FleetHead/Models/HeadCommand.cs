namespace SmartCampus.Application.Features.FleetHead.Models;

/// <summary>A queued command as the robot receives it. <see cref="TtlMs"/> is set for JOG only.</summary>
public sealed record HeadCommand(
    long Seq,
    string Kind,
    DateTimeOffset IssuedAt,
    int? PanSteps,
    int? TiltSteps,
    int? PanDir,
    int? TiltDir,
    double? PanDeg,
    double? TiltDeg,
    int? TtlMs,
    int? SweepDeg = null);
