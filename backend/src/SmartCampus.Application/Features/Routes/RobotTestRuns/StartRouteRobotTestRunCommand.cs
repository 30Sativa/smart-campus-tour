using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// ADR-0098: Technical Staff starts a route test run: the robot drives the revision's whole default order once and the
/// server measures every arrival. Writes the run, its legs and the PENDING ROUTE_TEST GoTo of the approach leg to S.
/// </summary>
public sealed record StartRouteRobotTestRunCommand(Guid RouteRevisionId, Guid ActorUserId) : ITourMutationCommand<RouteRobotTestRunView>;

public sealed class StartRouteRobotTestRunCommandValidator : AbstractValidator<StartRouteRobotTestRunCommand>
{
    public StartRouteRobotTestRunCommandValidator()
    {
        RuleFor(c => c.RouteRevisionId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}

public sealed class StartRouteRobotTestRunCommandHandler(
    IRouteRevisionRepository revisions,
    IPoiCheckRunRepository robots,
    IRouteRobotTestRepository runs,
    FleetCommandSettings settings,
    TimeProvider clock,
    ITourManagementRepository? tours = null,
    Tours.TourScheduleSettings? schedule = null,
    IRouteTestRunNotifier? notifier = null,
    IFleetTelemetryStore? telemetry = null)
    : IRequestHandler<StartRouteRobotTestRunCommand, RouteRobotTestRunView>
{
    public async Task<RouteRobotTestRunView> Handle(StartRouteRobotTestRunCommand command, CancellationToken ct)
    {
        var revision = await revisions.FindRevisionAsync(command.RouteRevisionId, ct)
            ?? throw new NotFoundException("Route revision", command.RouteRevisionId);
        var now = clock.GetUtcNow();
        var ready = await RouteRobotTestPreconditions.EvaluateAsync(revisions, new RobotRunSources(robots, tours, runs, telemetry), revision, settings,
            schedule?.EstimatedSpeedMetersPerSecond ?? Tours.TourScheduleSettings.DefaultEstimatedSpeedMetersPerSecond, now,
            lockRobot: true, ct);
        if (!ready.CanStart || ready.Robot is not { } robot)
            throw RouteRobotTestPreconditions.ToConflict(ready);

        var plan = RouteRobotTestLegPlan.For(revision, ready.Stops);
        var approach = plan[0];
        var goTo = RouteTestRobotCommands.GoTo(robot.Id, ready.Map.MapKey, ready.Map.FrameId, approach.X, approach.Y, approach.Yaw,
            now, now + settings.AcceptWindow, command.ActorUserId);
        runs.Add(goTo);

        var run = new RouteRobotTestRun
        {
            Id = Guid.NewGuid(),
            RouteRevisionId = revision.Id,
            MapVersionId = ready.Map.Id,
            RobotId = robot.Id,
            StartedByUserId = command.ActorUserId,
            StartedAt = now,
            Status = RouteRobotTestRunStatuses.Queued,
            CurrentLegIndex = approach.LegIndex
        };
        foreach (var leg in plan)
            run.RouteRobotTestLegs.Add(new RouteRobotTestLeg
            {
                Id = Guid.NewGuid(),
                RunId = run.Id,
                LegIndex = leg.LegIndex,
                FromNode = leg.FromNode,
                ToNode = leg.ToNode,
                TargetX = leg.X,
                TargetY = leg.Y,
                TargetYaw = leg.Yaw,
                RobotCommandId = leg.IsApproach ? goTo.Id : null,
                Status = RouteRobotTestLegStatuses.Pending
            });
        runs.Add(run);
        runs.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            RobotId = robot.Id,
            Action = "ROUTE_TEST_RUN_STARTED",
            EntityType = RouteRobotTestRunEnd.EntityType,
            EntityId = run.Id.ToString("D"),
            ResultCode = run.Status,
            OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new { RouteRevisionId = revision.Id, revision.RevisionNumber, robot.RobotCode, LegCount = plan.Count })
        });
        notifier?.RouteTestRunUpdated(run.Id, run.RouteRevisionId, run.Status);
        var starter = await revisions.FindUserAsync(command.ActorUserId, ct);
        return RouteRobotTestRunMapper.ToView(run, ready.Stops, robot, starter?.FullName);
    }
}
