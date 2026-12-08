using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Infrastructure;

public sealed record GetInfrastructureHealthQuery : IQuery<InfrastructureHealthDto>;
