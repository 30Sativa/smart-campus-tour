using SmartCampus.Application.Common.Abstractions.RobotDiagnostics;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.RobotDiagnostics.Queries.GetRobotDiagnostics;

public sealed record GetRobotDiagnosticsQuery(string RobotCode) : IQuery<RobotDiagnosticsDetailDto>;
