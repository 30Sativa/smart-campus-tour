using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using YamlDotNet.Core;
using YamlDotNet.Core.Events;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiCaptureQuaternion(decimal X, decimal Y, decimal Z, decimal W)
{
    public double Yaw => Math.Atan2(
        2d * (double)((W * Z) + (X * Y)),
        (double)((W * W) + (X * X) - (Y * Y) - (Z * Z)));
}
