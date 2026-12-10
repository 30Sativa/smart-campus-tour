using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record NetworkInterfaceMetrics(
    string Name,
    string Description,
    string Status,
    long BytesReceived,
    long BytesSent);
