using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ListMapDeploymentChecksQuery(Guid MapVersionId) : IRequest<IReadOnlyList<MapDeploymentCheckView>>;
