namespace SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;

public sealed record CommandArrivedPose(double X, double Y, double YawDeg, string? FrameId = null, Guid? MapVersionId = null);
