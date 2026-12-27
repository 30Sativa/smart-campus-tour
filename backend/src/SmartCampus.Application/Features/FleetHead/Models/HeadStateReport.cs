namespace SmartCampus.Application.Features.FleetHead.Models;

/// <summary>The robot's latest <c>head/state</c>, as reported on its poll.</summary>
public sealed record HeadStateReport(
    string State,
    bool Referenced,
    double? PanDeg,
    double? TiltDeg,
    DateTimeOffset? ObservedAt);
