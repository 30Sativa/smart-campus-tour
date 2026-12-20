namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// The active 3D model of a map version (ADR-0100): <see cref="Url"/> is a public Cloudinary .glb, drawn with the fit
/// <c>plan = Scale·R(Theta)·(x, y) + (X0, Y0)</c>; <see cref="Z0"/> lifts the scan along the model's vertical axis (metres,
/// v1.43). <see cref="Landmarks"/> and the residuals are null for IDENTITY.
/// </summary>
public sealed record MapVersionModelView(Guid Id, Guid MapVersionId, string Url, string Sha256, int SizeBytes, string FitMethod,
    double Theta, double Scale, double X0, double Y0, IReadOnlyList<MapModelLandmark>? Landmarks, double? MedianResidualMeters,
    double? MaxResidualMeters, DateTimeOffset UploadedAt, double Z0 = 0);

/// <summary>
/// Saves the model the browser just uploaded (or reuses one already in the map model folder). <see cref="Sha256"/> is the
/// hex SHA-256 of the file the browser computed; <see cref="Landmarks"/> is required for LANDMARKS and empty for IDENTITY.
/// <see cref="Z0"/> (optional, default 0) lifts the scan along the model's vertical axis, within ±50 m, with either fit.
/// </summary>
public sealed record SaveMapVersionModelRequest(Guid RequestId, string ModelUrl, string Sha256, int SizeBytes, string FitMethod,
    IReadOnlyList<MapModelLandmark>? Landmarks, double Z0 = 0);

public sealed record MapVersionModelRemoval(Guid MapVersionId, bool Removed);

/// <summary>
/// What the Technical page needs to send one model straight to Cloudinary: POST the file with every field of
/// <see cref="Fields"/> to <see cref="UploadUrl"/>, then save <see cref="StoredUrl"/>. Above <see cref="BudgetBytes"/> the
/// page warns; above <see cref="MaxBytes"/> Cloudinary and the save refuse it.
/// </summary>
public sealed record MapModelUploadTicket(string UploadUrl, IReadOnlyDictionary<string, string> Fields, string StoredUrl,
    int MaxBytes, int BudgetBytes);
