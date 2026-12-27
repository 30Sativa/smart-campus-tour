namespace SmartCampus.Application.Features.MapPoi.Common;

public sealed record RunningRobotView(Guid Id, string RobotCode, string? DisplayName, RobotReadinessView Readiness);
