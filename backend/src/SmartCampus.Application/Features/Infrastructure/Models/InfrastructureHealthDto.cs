using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record InfrastructureHealthDto(
    DateTimeOffset CollectedAt,
    HostSystemMetrics Host,
    BackendRuntimeMetrics Runtime,
    DatabaseHealthMetrics Database,
    DockerStackMetrics Docker,
    BackupHealthMetrics Backup);
