using MediatR;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPhysicalRobots;

/// <summary>Pickers never see a deactivated robot; only the robot page asks for them.</summary>
public sealed record ListPhysicalRobotsQuery(bool IncludeDeactivated = false) : IRequest<IReadOnlyList<PhysicalRobotStatus>>;
