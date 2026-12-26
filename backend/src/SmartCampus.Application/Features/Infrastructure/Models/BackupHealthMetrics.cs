namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record BackupHealthMetrics(
    string Status, // "HEALTHY", "STALE", "UNKNOWN" (evidence not visible), "INVALID"
    string? LastBackupTimestamp,
    double? AgeHours,
    string? Target,
    long? SizeBytes,
    string? Message);
