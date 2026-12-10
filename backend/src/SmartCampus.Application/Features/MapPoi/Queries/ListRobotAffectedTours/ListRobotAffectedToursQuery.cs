using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>What a map change (or, with no map, taking the robot out of use) would strand.</summary>
public sealed record ListRobotAffectedToursQuery(Guid RobotId, Guid? MapVersionId) : IRequest<IReadOnlyList<RobotAffectedTour>>;
