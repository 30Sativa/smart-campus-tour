using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Application.Features.RobotDiagnostics.Commands.IngestRobotDiagnostics;

public sealed record IngestRobotDiagnosticsResult(
    bool Accepted,
    DateTimeOffset ReceivedAt);
