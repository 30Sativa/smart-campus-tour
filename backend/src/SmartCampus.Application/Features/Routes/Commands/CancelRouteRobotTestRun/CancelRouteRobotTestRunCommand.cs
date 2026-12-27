using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Routes.RobotTestRuns;

namespace SmartCampus.Application.Features.Routes.Commands.CancelRouteRobotTestRun;

/// <summary>
/// ADR-0098: Technical Staff stops a Queued or Running route test run; it ends Aborted with AbortReason CANCELLED. An undelivered GoTo expires; a delivered one gets a
/// Cancel by targetCommandId, as the POI check's cancel does (ADR-0095 §7). Nothing is written to dbo.RouteTestRuns.
/// </summary>
public sealed record CancelRouteRobotTestRunCommand(Guid RunId, Guid ActorUserId) : ITourMutationCommand<RouteRobotTestRunView>;
