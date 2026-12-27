namespace SmartCampus.Application.Features.MapPoi.MapModels;

/// <summary>
/// The active 3D model of a map version (ADR-0100): <see cref="Url"/> is a public Cloudinary .glb, drawn with the fit
/// <c>plan = Scale·R(Theta)·(x, y) + (X0, Y0)</c>; <see cref="Z0"/> lifts the scan along the model's vertical axis (metres,
/// v1.43). <see cref="Landmarks"/> and the residuals are null for IDENTITY.
/// </summary>
public sealed record MapVersionModelView(Guid Id, Guid MapVersionId, string Url, string Sha256, int SizeBytes, string FitMethod,
    double Theta, double Scale, double X0, double Y0, IReadOnlyList<MapModelLandmark>? Landmarks, double? MedianResidualMeters,
    double? MaxResidualMeters, DateTimeOffset UploadedAt, double Z0 = 0);
