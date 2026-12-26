using MediatR;

namespace SmartCampus.Application.Features.MapPoi.Queries.GetMapPackage;

public sealed record GetMapPackageQuery(Guid Id, string? RequestingRobotCode = null) : IRequest<MapPackageDownload>;
