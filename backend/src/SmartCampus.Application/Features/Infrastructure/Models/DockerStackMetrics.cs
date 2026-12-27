namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record DockerStackMetrics(
    string Status, // "NOT_MONITORED" (no safe collector), "UNAVAILABLE"; "ONLINE" reserved
    string? Message,
    int TotalContainers,
    int RunningContainers,
    int UnhealthyContainers,
    IReadOnlyList<ContainerMetrics> Containers);
