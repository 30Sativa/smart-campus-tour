using SmartCampus.Application.Features.MapPoi.MapModels;

namespace SmartCampus.Application.Features.MapPoi.Commands.SaveMapVersionModel;

/// <summary>
/// Saves the model the browser just uploaded (or reuses one already in the map model folder). <see cref="Sha256"/> is the
/// hex SHA-256 of the file the browser computed; <see cref="Landmarks"/> is required for LANDMARKS and empty for IDENTITY.
/// <see cref="Z0"/> (optional, default 0) lifts the scan along the model's vertical axis, within ±50 m, with either fit.
/// </summary>
public sealed record SaveMapVersionModelRequest(Guid RequestId, string ModelUrl, string Sha256, int SizeBytes, string FitMethod,
    IReadOnlyList<MapModelLandmark>? Landmarks, double Z0 = 0);
