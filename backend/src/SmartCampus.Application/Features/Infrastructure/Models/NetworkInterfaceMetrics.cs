namespace SmartCampus.Application.Features.Infrastructure.Models;

public sealed record NetworkInterfaceMetrics(
    string Name,
    string Description,
    string Status,
    long BytesReceived,
    long BytesSent);
