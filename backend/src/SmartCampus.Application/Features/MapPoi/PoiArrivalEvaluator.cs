using System.Globalization;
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
            DeviationMessage(distanceErrorM, yawErrorDeg, settings));
    }

    /// <summary>
    /// "Lệch 0,18 m / 37° (ngưỡng 0,50 m)": the measured error first, so a technician reads what happened, then the limit.
    /// At 180° the heading is not checked (ADR-0095) and only recorded, so the limit names metres alone.
    /// </summary>
    public static string DeviationMessage(double distanceErrorM, double yawErrorDeg, FleetCommandSettings settings)
    {
        var measured = $"Lệch {Number(distanceErrorM, "0.00")} m / {Number(yawErrorDeg, "0")}°";
        var limit = settings.ArrivalToleranceDegrees >= 180.0
            ? $"ngưỡng {Number(settings.ArrivalToleranceMeters, "0.00")} m"
            : $"ngưỡng {Number(settings.ArrivalToleranceMeters, "0.00")} m / {Number(settings.ArrivalToleranceDegrees, "0")}°";
        return $"{measured} ({limit})";
    }

    // Vietnamese decimal comma without relying on ICU culture data being present in the container.
    private static string Number(double value, string format) =>
        value.ToString(format, CultureInfo.InvariantCulture).Replace('.', ',');

    public static double WrappedAngleErrorDeg(double actualDeg, double targetDeg)
    {
        var diff = actualDeg - targetDeg;
        var wrapped = ((diff + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
        return Math.Abs(wrapped);
    }
}
