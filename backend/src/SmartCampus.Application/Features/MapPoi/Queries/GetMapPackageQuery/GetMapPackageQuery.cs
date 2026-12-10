using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record GetMapPackageQuery(Guid Id, string? RequestingRobotCode = null) : IRequest<MapPackageDownload>;
