using FluentValidation;
using FluentValidation.Results;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>One landmark pair: a point of the ROS <c>map</c> frame and the same point in the model (glTF x and z, metres).</summary>
public sealed record MapModelLandmark(double MapX, double MapY, double ModelX, double ModelZ);

public sealed record MapModelFitResult(double Theta, double Scale, double X0, double Y0, double? MedianResidualMeters,
    double? MaxResidualMeters);

/// <summary>
/// ADR-0100 decision 4: <c>plan = s·R(θ)·(x, y) + (x0, y0)</c>, drawn at glTF <c>(plan.x, floor, −plan.y)</c>. The server
/// computes the least-squares similarity from the landmark pairs, so the record keeps the pairs it was computed from.
/// </summary>
public static class MapModelFit
{
    public const int MinLandmarks = 3;
    public const int MaxLandmarks = 12;
    public const double MaxCoordinateMeters = 10_000;

    /// <summary>The points must spread at least this far off one line (standard deviation across it), on both sides.</summary>
    public const double MinSpreadMeters = 0.1;

    /// <summary>A .glb is in metres, so a fit far from 1:1 means a wrong pair or a model in other units.</summary>
    public const double MinScale = 0.5;
    public const double MaxScale = 2.0;

    public static MapModelFitResult Identity { get; } = new(0, 1, 0, 0, null, null);

    public static MapModelFitResult Solve(IReadOnlyList<MapModelLandmark> landmarks)
    {
        if (landmarks.Count is < MinLandmarks or > MaxLandmarks)
            throw Invalid($"Cần từ {MinLandmarks} đến {MaxLandmarks} cặp điểm mốc.");
        if (landmarks.Any(l => !Finite(l.MapX) || !Finite(l.MapY) || !Finite(l.ModelX) || !Finite(l.ModelZ)))
            throw Invalid($"Tọa độ điểm mốc phải là số trong khoảng ±{MaxCoordinateMeters:0} m.");

        // Plan coordinates of the model points: glTF (x, z) is drawn at plan (x, −z).
        var p = landmarks.Select(l => (X: l.MapX, Y: l.MapY)).ToArray();
        var q = landmarks.Select(l => (X: l.ModelX, Y: -l.ModelZ)).ToArray();
        if (Spread(p) < MinSpreadMeters || Spread(q) < MinSpreadMeters)
            throw Invalid("Các điểm mốc gần như thẳng hàng. Chọn ít nhất ba điểm không cùng một đường, cách xa nhau.");

        var (pxMean, pyMean) = (p.Average(v => v.X), p.Average(v => v.Y));
        var (qxMean, qyMean) = (q.Average(v => v.X), q.Average(v => v.Y));
        double a = 0, b = 0, norm = 0;
        for (var i = 0; i < p.Length; i++)
        {
            var (px, py) = (p[i].X - pxMean, p[i].Y - pyMean);
            var (qx, qy) = (q[i].X - qxMean, q[i].Y - qyMean);
            a += px * qx + py * qy;
            b += px * qy - py * qx;
            norm += px * px + py * py;
        }
        var theta = Math.Atan2(b, a);
        var scale = Math.Sqrt(a * a + b * b) / norm;
        if (!(scale >= MinScale && scale <= MaxScale))
            throw Invalid($"Tỉ lệ khớp {scale:0.###} không nằm trong khoảng {MinScale} đến {MaxScale}. Kiểm tra lại các cặp điểm, mô hình phải dùng đơn vị mét.");
        var (cos, sin) = (scale * Math.Cos(theta), scale * Math.Sin(theta));
        var x0 = qxMean - (cos * pxMean - sin * pyMean);
        var y0 = qyMean - (sin * pxMean + cos * pyMean);

        var residuals = p.Select((v, i) => Math.Sqrt(Math.Pow(cos * v.X - sin * v.Y + x0 - q[i].X, 2)
                + Math.Pow(sin * v.X + cos * v.Y + y0 - q[i].Y, 2)))
            .Order().ToArray();
        var median = residuals.Length % 2 == 1
            ? residuals[residuals.Length / 2]
            : (residuals[residuals.Length / 2 - 1] + residuals[residuals.Length / 2]) / 2;
        return new(theta, scale, x0, y0, median, residuals[^1]);
    }

    private static bool Finite(double value) => double.IsFinite(value) && Math.Abs(value) <= MaxCoordinateMeters;

    /// <summary>The standard deviation across the best line through the points: the root of the smaller covariance eigenvalue.</summary>
    private static double Spread(IReadOnlyList<(double X, double Y)> points)
    {
        var (mx, my) = (points.Average(v => v.X), points.Average(v => v.Y));
        double sxx = 0, syy = 0, sxy = 0;
        foreach (var (x, y) in points)
        {
            sxx += (x - mx) * (x - mx);
            syy += (y - my) * (y - my);
            sxy += (x - mx) * (y - my);
        }
        (sxx, syy, sxy) = (sxx / points.Count, syy / points.Count, sxy / points.Count);
        var half = (sxx + syy) / 2;
        var min = half - Math.Sqrt(Math.Pow((sxx - syy) / 2, 2) + sxy * sxy);
        return Math.Sqrt(Math.Max(0, min));
    }

    private static ValidationException Invalid(string message) =>
        new([new ValidationFailure("landmarks", message) { ErrorCode = MapModelCodes.LandmarksInvalid }]);
}
