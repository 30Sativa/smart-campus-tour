using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record RobotCredentialAuditEntry(
    long Id, string RobotCode, string Action, Guid? ActorUserId, string? ActorName,
    string? Hint, string? Reason, string Source, DateTimeOffset OccurredAt, string? ResultCode);
