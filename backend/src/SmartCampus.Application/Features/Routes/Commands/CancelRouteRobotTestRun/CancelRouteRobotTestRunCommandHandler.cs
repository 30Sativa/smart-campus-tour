using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.CancelPoiCheckRun;
using SmartCampus.Application.Features.Routes.RobotTestRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.Commands.CancelRouteRobotTestRun;

public sealed class CancelRouteRobotTestRunCommandHandler(
    IRouteRobotTestRepository runs,
    IRobotCommandRepository robotCommands,
    IRouteRevisionRepository revisions,
    IPhysicalRobotRepository robots,
    TimeProvider clock,
    IRouteTestRunNotifier notifier)
    : IRequestHandler<CancelRouteRobotTestRunCommand, RouteRobotTestRunView>
{
    public const string RunNotActiveCode = "RUN_NOT_ACTIVE";

    public async Task<RouteRobotTestRunView> Handle(CancelRouteRobotTestRunCommand command, CancellationToken ct)
    {
        // The command before the run, as a poll and a report take them; the other order deadlocks with them. The robot before
        // both: a report holds it while it moves the run on to the command of the next leg.
        var known = await runs.FindRunAsync(command.RunId, ct) ?? throw new NotFoundException("Route test run", command.RunId);
        await robots.LockPhysicalRobotAsync(known.RobotId, ct);
        var goTo = await robotCommands.LockOpenGoToAsync(known.RobotId, RobotCommandPurposes.RouteTest, ct);
        var run = await runs.LockRunAsync(command.RunId, ct) ?? throw new NotFoundException("Route test run", command.RunId);
        if (!RouteRobotTestRunStatuses.IsOpen(run.Status))
            throw new ConflictException("Lượt chạy thử không còn ở trạng thái đang chạy.", RunNotActiveCode);

        var now = clock.GetUtcNow();
        var leg = run.RouteRobotTestLegs.FirstOrDefault(item => item.LegIndex == run.CurrentLegIndex);
        if (goTo is not null)
        {
            if (goTo.State == RobotCommandStates.Pending)
                goTo.Expire(now, CancelPoiCheckRunCommandHandler.CancelledByStaffReason);
            else if (goTo.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted &&
                     await robotCommands.LockOpenCancelOfAsync(goTo.Id, ct) is null)
                robotCommands.Add(RobotCommand.CancelOf(goTo, now, command.ActorUserId));
        }
        if (leg is not null && RouteRobotTestLegStatuses.IsOpen(leg.Status) && leg.RobotCommandId is not null)
        {
            leg.Status = RouteRobotTestLegStatuses.Failed;
            leg.FailureCode = CancelPoiCheckRunCommandHandler.CancelledByStaffReason;
            leg.FinishedAt = now;
        }
        RouteRobotTestRunEnd.Apply(runs, notifier, run, RouteRobotTestRunStatuses.Aborted,
            CancelPoiCheckRunCommandHandler.CancelledByStaffReason, "Kỹ thuật viên đã hủy lượt chạy thử.", now, command.ActorUserId,
            RouteRobotTestAbortReasons.Cancelled);

        var stops = await revisions.GetStopsAsync(run.RouteRevisionId, ct);
        var robotCode = await revisions.GetRobotCodeAsync(run.RobotId, ct);
        var robot = robotCode is null ? null : await revisions.FindPhysicalRobotAsync(robotCode, ct);
        return RouteRobotTestRunMapper.ToView(run, stops, robot, (await revisions.FindUserAsync(run.StartedByUserId, ct))?.FullName);
    }
}
