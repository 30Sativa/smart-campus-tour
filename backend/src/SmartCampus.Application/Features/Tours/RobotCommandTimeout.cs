using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>What the clock or the telemetry stream says must happen to an open command; null for nothing yet.</summary>
public sealed record RobotCommandTimeout(string State, string Reason);
