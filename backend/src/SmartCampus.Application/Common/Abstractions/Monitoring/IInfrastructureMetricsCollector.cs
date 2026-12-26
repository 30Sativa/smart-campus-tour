using SmartCampus.Application.Features.Infrastructure.Models;

namespace SmartCampus.Application.Common.Abstractions.Monitoring;

public interface IInfrastructureMetricsCollector
{
    Task<InfrastructureHealthDto> CollectAsync(CancellationToken cancellationToken);
}
