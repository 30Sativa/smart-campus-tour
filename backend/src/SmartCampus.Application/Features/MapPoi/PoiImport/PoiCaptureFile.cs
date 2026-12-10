using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using YamlDotNet.Core;
using YamlDotNet.Core.Events;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiCaptureFile(
    string Id, string Name, string MapYaml, string FrameId,
    decimal X, decimal Y, decimal Yaw, PoiCaptureQuaternion? Quaternion, bool Verified);
