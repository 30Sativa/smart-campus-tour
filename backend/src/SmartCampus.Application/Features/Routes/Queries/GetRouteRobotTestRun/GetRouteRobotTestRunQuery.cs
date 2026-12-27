using MediatR;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Queries.GetRouteRobotTestRun;

/// <summary>ADR-0098: one route test run with its legs.</summary>
public sealed record GetRouteRobotTestRunQuery(Guid RunId) : IRequest<RouteRobotTestRunView>;
