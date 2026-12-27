using System.Globalization;

namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>
/// A parsed POI camera preset. <see cref="PanDeg"/>/<see cref="TiltDeg"/> are set for a fixed angle (FRONT, LEFT,
/// RIGHT, ANGLE); <see cref="SweepDeg"/> only for a SWEEP with its own amplitude; NONE has nothing.
/// </summary>
public sealed record PoiCameraAction(string Kind, double? PanDeg, double? TiltDeg, int? SweepDeg)
{
    public override string ToString() => Kind switch
    {
        PoiCameraPresets.Angle => $"{PoiCameraPresets.Angle}:{Format(PanDeg!.Value)},{Format(TiltDeg!.Value)}",
        PoiCameraPresets.Sweep when SweepDeg is { } sweep => $"{PoiCameraPresets.Sweep}:{sweep.ToString(CultureInfo.InvariantCulture)}",
        _ => Kind
    };

    // "0.#" never prints "-0": a negative zero is normalized to 0 when parsed (value + 0.0).
    private static string Format(double value) => (value == 0 ? 0 : value).ToString("0.#", CultureInfo.InvariantCulture);
}
