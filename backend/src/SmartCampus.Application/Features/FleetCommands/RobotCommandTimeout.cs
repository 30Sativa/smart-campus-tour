namespace SmartCampus.Application.Features.FleetCommands;

/// <summary>What the clock or the telemetry stream says must happen to an open command; null for nothing yet.</summary>
public sealed record RobotCommandTimeout(string State, string Reason);
