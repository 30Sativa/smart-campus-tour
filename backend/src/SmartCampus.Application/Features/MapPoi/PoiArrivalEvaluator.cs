using SmartCampus.Application.Features.FleetSync;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiArrivalEvaluation(
    bool IsMapMatch,
    bool IsWithinTolerance,
    double? DistanceErrorM,
    double? YawErrorDeg,
    string? FailureCode,
    string? FailureMessage);

public static class PoiArrivalEvaluator
{
    public const string MapMismatchCode = "MAP_MISMATCH";
    public const string PoseDeviationCode = "POSE_DEVIATION";
    public const string MissingArrivedPoseCode = "MISSING_ARRIVED_POSE";

    public static PoiArrivalEvaluation Evaluate(
        Guid expectedMapVersionId,
        double targetX,
        double targetY,
        double targetYawRad,
        double? arrivedX,
        double? arrivedY,
        double? arrivedYawDeg,
        string? arrivedFrameId,
        Guid? arrivedMapVersionId,
        FleetCommandSettings settings)
    {
        if (arrivedX is null || arrivedY is null || arrivedYawDeg is null)
            return new PoiArrivalEvaluation(false, false, null, null, MissingArrivedPoseCode,
                "Robot báo ARRIVED nhưng thiếu tọa độ arrivedPose.");

        if (!string.Equals(arrivedFrameId, "map", StringComparison.Ordinal) ||
            arrivedMapVersionId != expectedMapVersionId)
        {
            return new PoiArrivalEvaluation(false, false, null, null, MapMismatchCode,
                "Bản đồ hoặc frameId khi robot tới điểm không khớp bản đồ của POI.");
        }

        var dx = arrivedX.Value - targetX;
        var dy = arrivedY.Value - targetY;
        var distanceErrorM = Math.Sqrt(dx * dx + dy * dy);
        var targetYawDeg = targetYawRad * (180.0 / Math.PI);
        var yawErrorDeg = WrappedAngleErrorDeg(arrivedYawDeg.Value, targetYawDeg);

        var withinTolerance = distanceErrorM <= settings.ArrivalToleranceMeters &&
                              yawErrorDeg <= settings.ArrivalToleranceDegrees;
        if (withinTolerance)
            return new PoiArrivalEvaluation(true, true, distanceErrorM, yawErrorDeg, null, null);

        return new PoiArrivalEvaluation(true, false, distanceErrorM, yawErrorDeg, PoseDeviationCode,
            $"Sai số vị trí {distanceErrorM:F2} m (ngưỡng {settings.ArrivalToleranceMeters:F2} m) hoặc góc {yawErrorDeg:F1}° (ngưỡng {settings.ArrivalToleranceDegrees:F1}°).");
    }

    public static double WrappedAngleErrorDeg(double actualDeg, double targetDeg)
    {
        var diff = actualDeg - targetDeg;
        var wrapped = ((diff + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
        return Math.Abs(wrapped);
    }
}
