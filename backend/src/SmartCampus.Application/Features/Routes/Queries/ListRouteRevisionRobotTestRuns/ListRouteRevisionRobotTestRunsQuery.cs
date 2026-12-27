using MediatR;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Queries.ListRouteRevisionRobotTestRuns;

/// <summary>ADR-0098: whether a route test run can start on the revision now (the start conditions, without locks) and its runs.</summary>
public sealed record ListRouteRevisionRobotTestRunsQuery(Guid RouteRevisionId) : IRequest<RouteRevisionRobotTestRunsView>;
