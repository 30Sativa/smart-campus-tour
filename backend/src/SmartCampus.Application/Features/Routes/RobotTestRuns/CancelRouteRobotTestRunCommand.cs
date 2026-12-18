using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// ADR-0098: Technical Staff stops a Queued or Running route test run; it ends Aborted with AbortReason CANCELLED. An undelivered GoTo expires; a delivered one gets a
/// Cancel by targetCommandId, as the POI check's cancel does (ADR-0095 §7). Nothing is written to dbo.RouteTestRuns.
/// </summary>
public sealed record CancelRouteRobotTestRunCommand(Guid RunId, Guid ActorUserId) : ITourMutationCommand<RouteRobotTestRunView>;

public sealed class CancelRouteRobotTestRunCommandValidator : AbstractValidator<CancelRouteRobotTestRunCommand>
{
    public CancelRouteRobotTestRunCommandValidator()
    {
        RuleFor(c => c.RunId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}

public sealed class CancelRouteRobotTestRunCommandHandler(
    IRouteRobotTestRepository runs,
    IRouteRevisionRepository revisions,
    ITourManagementRepository tourManagement,
    TimeProvider clock,
    IRouteTestRunNotifier? notifier = null)
    : IRequestHandler<CancelRouteRobotTestRunCommand, RouteRobotTestRunView>
{
    public const string RunNotActiveCode = "RUN_NOT_ACTIVE";

    public async Task<RouteRobotTestRunView> Handle(CancelRouteRobotTestRunCommand command, CancellationToken ct)
    {
        var run = await runs.LockRunAsync(command.RunId, ct) ?? throw new NotFoundException("Route test run", command.RunId);
        if (!RouteRobotTestRunStatuses.IsOpen(run.Status))
            throw new ConflictException("Lượt chạy thử không còn ở trạng thái đang chạy.", RunNotActiveCode);

        var now = clock.GetUtcNow();
        var leg = run.RouteRobotTestLegs.FirstOrDefault(item => item.LegIndex == run.CurrentLegIndex);
        if (leg?.RobotCommandId is { } commandId && await tourManagement.LockCommandAsync(commandId, ct) is { IsOpen: true } goTo)
        {
            if (goTo.State == RobotCommandStates.Pending)
                goTo.Expire(now, CancelPoiCheckRunCommandHandler.CancelledByStaffReason);
            else if (goTo.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted &&
                     await runs.LockOpenCancelAsync(goTo.Id, ct) is null)
                runs.Add(RouteTestRobotCommands.CancelOf(goTo, now, command.ActorUserId));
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
