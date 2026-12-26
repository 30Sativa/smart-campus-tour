using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Infrastructure.Models;

namespace SmartCampus.Application.Features.Infrastructure.Queries.GetInfrastructureHealth;

public sealed record GetInfrastructureHealthQuery : IQuery<InfrastructureHealthDto>;
