using SmartCampus.Application.Features.Infrastructure;

namespace SmartCampus.Application.Common.Abstractions.Monitoring;

public interface IInfrastructureMetricsCollector
{
    Task<InfrastructureHealthDto> CollectAsync(CancellationToken cancellationToken);
}
