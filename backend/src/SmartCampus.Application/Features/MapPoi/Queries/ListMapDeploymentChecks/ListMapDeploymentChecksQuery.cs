using MediatR;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListMapDeploymentChecks;

public sealed record ListMapDeploymentChecksQuery(Guid MapVersionId) : IRequest<IReadOnlyList<MapDeploymentCheckView>>;
