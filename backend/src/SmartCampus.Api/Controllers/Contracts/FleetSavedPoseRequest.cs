namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>Fleet Sync <c>lastSavedPose</c> (ADR-0100 update): optional, absent from older bridges.</summary>
public sealed record FleetSavedPoseRequest(double X, double Y, double YawDeg, Guid MapVersionId, DateTimeOffset SavedAt);
