using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Common.Abstractions.FleetSync;

public sealed record RobotCredentialView(
    string RobotCode, string Status, DateTimeOffset? IssuedAt, Guid? IssuedByUserId,
    string? IssuedByName, string? Hint, DateTimeOffset? RevokedAt, Guid? RevokedByUserId,
    string? RevokedByName, string RowVersion, IReadOnlyList<RobotCredentialAuditEntry> History);
