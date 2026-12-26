using MediatR;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListRobotAffectedTours;

/// <summary>What a map change (or, with no map, taking the robot out of use) would strand.</summary>
public sealed record ListRobotAffectedToursQuery(Guid RobotId, Guid? MapVersionId) : IRequest<IReadOnlyList<RobotAffectedTour>>;
