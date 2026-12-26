namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiArrivalEvaluation(
    bool IsMapMatch,
    bool IsWithinTolerance,
    double? DistanceErrorM,
    double? YawErrorDeg,
    string? FailureCode,
    string? FailureMessage);
