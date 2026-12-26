using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>How a route test run ends, shared by its progress and the Technical Staff cancel.</summary>
internal static class RouteRobotTestRunEnd
{
    public const string EntityType = "RouteRobotTestRun";

    public static void Apply(IRouteRobotTestRepository runs, IRouteTestRunNotifier? notifier, RouteRobotTestRun run, string status,
        string? code, string? message, DateTimeOffset now, Guid? actorUserId, string? abortReason = null)
    {
        run.Status = status;
        run.AbortReason = abortReason;
        run.FailureCode = code is { Length: > 100 } ? code[..100] : code;
        run.FailureMessage = message is { Length: > 1000 } ? message[..1000] : message;
        run.FinishedAt = now;
        runs.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId, RobotId = run.RobotId, Action = status switch
            {
                RouteRobotTestRunStatuses.Passed => "ROUTE_TEST_RUN_PASSED",
                RouteRobotTestRunStatuses.Aborted when abortReason == RouteRobotTestAbortReasons.Cancelled => "ROUTE_TEST_RUN_CANCELLED",
                RouteRobotTestRunStatuses.Aborted => "ROUTE_TEST_RUN_ABORTED",
                RouteRobotTestRunStatuses.Cancelled => "ROUTE_TEST_RUN_CANCELLED",
                RouteRobotTestRunStatuses.TimedOut => "ROUTE_TEST_RUN_TIMED_OUT",
                _ => "ROUTE_TEST_RUN_FAILED"
            },
            EntityType = EntityType, EntityId = run.Id.ToString("D"), ResultCode = code ?? status, OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { run.RouteRevisionId, run.CurrentLegIndex, run.RouteTestRunId, run.AbortReason })
        });
        notifier?.RouteTestRunUpdated(run.Id, run.RouteRevisionId, run.Status);
    }
}
