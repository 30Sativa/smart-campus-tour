namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record FleetTelemetryApplyResult(
    bool Applied,
    FleetTelemetrySnapshot Current);
