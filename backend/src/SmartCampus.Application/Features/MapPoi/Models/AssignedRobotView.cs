namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>An active physical robot whose AssignedMapVersionId is this version ("Đã gán · amr_05").</summary>
public sealed record AssignedRobotView(Guid RobotId, string RobotCode);
