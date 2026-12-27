namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotInitialPose;

/// <summary><paramref name="Source"/> (ADR-0100 update): "manual" (default, picked on the map) or "lastSaved" ("Dùng lại").</summary>
public sealed record SetRobotInitialPoseRequest(decimal X, decimal Y, decimal YawDeg, string? Source = null);
