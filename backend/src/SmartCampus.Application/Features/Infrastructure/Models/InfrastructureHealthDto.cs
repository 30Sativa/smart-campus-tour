namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record InfrastructureHealthDto(
    DateTimeOffset CollectedAt,
    HostSystemMetrics Host,
    BackendRuntimeMetrics Runtime,
    DatabaseHealthMetrics Database,
    DockerStackMetrics Docker,
    BackupHealthMetrics Backup);
