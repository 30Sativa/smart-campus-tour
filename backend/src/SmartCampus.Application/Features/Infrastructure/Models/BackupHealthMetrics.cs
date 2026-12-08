using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record BackupHealthMetrics(
    string Status, // "HEALTHY", "STALE", "UNKNOWN" (evidence not visible), "INVALID"
    string? LastBackupTimestamp,
    double? AgeHours,
    string? Target,
    long? SizeBytes,
    string? Message);
