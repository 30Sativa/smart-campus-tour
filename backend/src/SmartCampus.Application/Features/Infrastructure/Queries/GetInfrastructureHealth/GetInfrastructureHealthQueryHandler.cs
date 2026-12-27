using MediatR;
using SmartCampus.Application.Common.Abstractions.Monitoring;
using SmartCampus.Application.Features.Infrastructure.Models;

namespace SmartCampus.Application.Features.Infrastructure.Queries.GetInfrastructureHealth;

public sealed class GetInfrastructureHealthQueryHandler(
    IInfrastructureMetricsCollector collector)
    : IRequestHandler<GetInfrastructureHealthQuery, InfrastructureHealthDto>
{
    public Task<InfrastructureHealthDto> Handle(
        GetInfrastructureHealthQuery request,
        CancellationToken cancellationToken) =>
        collector.CollectAsync(cancellationToken);
}
