using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using YamlDotNet.Core;
using YamlDotNet.Core.Events;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class PoiCaptureFileException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
