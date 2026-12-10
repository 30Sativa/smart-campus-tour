using System.Globalization;
using System.Security.Cryptography;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// Ready, or the first condition that failed with its code and Vietnamese sentence. <see cref="Detail"/> is a smaller second
/// sentence about the history behind it (the newest check was on another map or failed); writers' 409s use only
/// <see cref="Message"/>.
/// </summary>
public sealed record RobotMapReadinessResult(string? Code, string? Message, string? Detail = null)
{
    public static readonly RobotMapReadinessResult Ready = new(null, null);

    public bool IsReady => Code is null;
}
