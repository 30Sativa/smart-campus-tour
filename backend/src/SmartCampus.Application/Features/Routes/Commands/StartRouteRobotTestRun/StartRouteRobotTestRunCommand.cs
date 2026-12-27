using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Commands.StartRouteRobotTestRun;

/// <summary>
/// ADR-0098: Technical Staff starts a route test run: the robot drives the revision's whole default order once and the
/// server measures every arrival. Writes the run, its legs and the PENDING ROUTE_TEST GoTo of the approach leg to S.
/// </summary>
public sealed record StartRouteRobotTestRunCommand(Guid RouteRevisionId, Guid ActorUserId) : ITourMutationCommand<RouteRobotTestRunView>;
