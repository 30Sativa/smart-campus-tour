namespace SmartCampus.Application.Features.MapPoi.PoiImport;

public sealed record PoiCaptureQuaternion(decimal X, decimal Y, decimal Z, decimal W)
{
    public double Yaw => Math.Atan2(
        2d * (double)((W * Z) + (X * Y)),
        (double)((W * W) + (X * X) - (Y * Y) - (Z * Z)));
}
