namespace SmartCampus.Application.Features.MapPoi.Common;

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
