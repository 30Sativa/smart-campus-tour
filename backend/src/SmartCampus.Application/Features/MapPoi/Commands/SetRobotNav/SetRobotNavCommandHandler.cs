using MediatR;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.SetRobotNav;

public sealed class SetRobotNavCommandHandler(
    IPhysicalRobotRepository robots,
    IPoiCheckRunRepository poiCheckRuns,
    IRobotCommandRepository robotCommands,
    TimeProvider clock,
    ITechnicalNavAndPoiCheckNotifier notifier)
    : IRequestHandler<SetRobotNavCommand, RobotNavCommandView>
{
    public async Task<RobotNavCommandView> Handle(SetRobotNavCommand command, CancellationToken ct)
    {
        var robot = await robots.LockPhysicalRobotAsync(command.RobotId, ct)
            ?? throw new NotFoundException("Physical robot", command.RobotId);
        RobotLifecycleRules.EnsureActive(robot);

        if (await poiCheckRuns.HasActiveMappingSessionAsync(robot.Id, ct))
            throw new ConflictException("Robot đang quét bản đồ, không thể bật/tắt dẫn đường.", "NAV_MAPPING");

        if (robot.AssignedMapVersionId is null || robot.RobotMapLoad?.LoadedMapVersionId != robot.AssignedMapVersionId)
            throw new ConflictException("Robot chưa nạp bản đồ đang được gán.", "NAV_NO_MAP");

        if (robot.CurrentTourId is not null ||
            await robotCommands.HasOpenPrimaryAsync(robot.Id, ct) ||
            await poiCheckRuns.HasOpenPoiCheckRunAsync(robot.Id, ct))
            throw new ConflictException("Robot đang bận thực hiện lệnh hoặc phiên kiểm tra khác.", "NAV_BUSY");

        var now = clock.GetUtcNow();
        var navCommand = command.Active
            ? RobotCommand.StartNav(robot.Id, now, command.ActorUserId)
            : RobotCommand.StopNav(robot.Id, now, command.ActorUserId);
        robotCommands.Add(navCommand);
        notifier.RobotNavUpdated(robot.Id, robot.NavActive, navCommand.Kind);

        return new RobotNavCommandView(navCommand.Id, robot.Id, navCommand.Kind, navCommand.State);
    }
}
