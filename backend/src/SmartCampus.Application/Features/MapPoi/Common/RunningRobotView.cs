using System.Globalization;
using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record RunningRobotView(Guid Id, string RobotCode, string? DisplayName, RobotReadinessView Readiness);
