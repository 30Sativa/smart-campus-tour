using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;

public sealed record RobotDiagnosticsReport(
    string RobotId,
    DateTimeOffset ReportedAt,
    MiniPcResourcesReport? MiniPc,
    Ros2SystemReport? Ros2,
    SensorHealthReport? Sensors,
    string? HostId = null,
    string? Hostname = null);
