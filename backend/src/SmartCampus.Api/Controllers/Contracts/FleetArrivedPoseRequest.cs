namespace SmartCampus.Api.Controllers.Contracts;

public sealed record FleetArrivedPoseRequest(double X, double Y, double YawDeg, string? FrameId = null, Guid? MapVersionId = null);
