using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record RobotCredentialAuditFilter(
    string? Action, string? RobotCode, Guid? ActorUserId, DateTimeOffset? From,
    DateTimeOffset? To, int Page, int PageSize = 50);
