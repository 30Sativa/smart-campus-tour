using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record RobotCredentialChangeResult(
    string RobotCode, string? Secret, string? Hint, DateTimeOffset? IssuedAt, string Status);
