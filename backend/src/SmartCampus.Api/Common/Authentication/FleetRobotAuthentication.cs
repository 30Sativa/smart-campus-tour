using System.Security.Claims;
using System.Text.Encodings.Web;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Options;
using SmartCampus.Application.Common.Abstractions.FleetSync;

namespace SmartCampus.Api.Common.Authentication;

public static class FleetRobotAuthentication
{
    public const string Scheme = "FleetRobot";
    public const string RobotCodeClaim = "robot_code";
    public const string SourceTypeClaim = "robot_source_type";
    public const string DisplayNameClaim = "robot_display_name";
    public const string NeedsInspectionClaim = "robot_needs_inspection";
    public static readonly object RequestProofItemKey = new();

    private static readonly Regex RobotCodePattern = new("^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$", RegexOptions.Compiled);

    public static bool IsValidRobotCode(string? robotCode) =>
        !string.IsNullOrEmpty(robotCode) && robotCode.Length <= 100 && RobotCodePattern.IsMatch(robotCode);

    public static FleetRobotAuthenticationProof GetRequiredProof(this HttpContext httpContext) =>
        httpContext.Items.TryGetValue(RequestProofItemKey, out var value) && value is FleetRobotAuthenticationProof proof
            ? proof
            : throw new InvalidOperationException("Authenticated Fleet Robot proof was unavailable for this request.");

    public static string GetRequiredRobotCode(this HttpContext httpContext) =>
        httpContext.GetRequiredProof().Identity.RobotCode;
}
