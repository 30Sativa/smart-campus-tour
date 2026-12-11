using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record SetRobotNavRequest(bool Active);

public sealed record RobotNavCommandView(Guid CommandId, Guid RobotId, string Kind, string State);

public sealed record SetRobotNavCommand(Guid RobotId, Guid ActorUserId, bool Active) : ITourMutationCommand<RobotNavCommandView>;

public sealed class SetRobotNavCommandValidator : AbstractValidator<SetRobotNavCommand>
{
    public SetRobotNavCommandValidator()
    {
        RuleFor(c => c.RobotId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}

public sealed class SetRobotNavCommandHandler(
    IPoiCheckRunRepository poiCheckRuns,
    TimeProvider clock,
    ITechnicalNavAndPoiCheckNotifier? notifier = null)
    : IRequestHandler<SetRobotNavCommand, RobotNavCommandView>
{
    public async Task<RobotNavCommandView> Handle(SetRobotNavCommand command, CancellationToken ct)
    {
        var robot = await poiCheckRuns.LockPhysicalRobotAsync(command.RobotId, ct)
            ?? throw new NotFoundException("Physical robot", command.RobotId);
        RobotLifecycleRules.EnsureActive(robot);

        if (await poiCheckRuns.HasActiveMappingSessionAsync(robot.Id, ct))
            throw new ConflictException("Robot đang quét bản đồ, không thể bật/tắt dẫn đường.", "NAV_MAPPING");

        if (robot.AssignedMapVersionId is null || robot.RobotMapLoad?.LoadedMapVersionId != robot.AssignedMapVersionId)
            throw new ConflictException("Robot chưa nạp bản đồ đang được gán.", "NAV_NO_MAP");

        if (robot.CurrentTourId is not null ||
            await poiCheckRuns.HasOpenPrimaryCommandAsync(robot.Id, ct) ||
            await poiCheckRuns.HasOpenPoiCheckRunAsync(robot.Id, ct))
            throw new ConflictException("Robot đang bận thực hiện lệnh hoặc phiên kiểm tra khác.", "NAV_BUSY");

        var now = clock.GetUtcNow();
        var navCommand = command.Active
            ? RobotCommand.StartNav(robot.Id, now, command.ActorUserId)
            : RobotCommand.StopNav(robot.Id, now, command.ActorUserId);
        poiCheckRuns.Add(navCommand);
        notifier?.RobotNavUpdated(robot.Id, robot.NavActive, navCommand.Kind);

        return new RobotNavCommandView(navCommand.Id, robot.Id, navCommand.Kind, navCommand.State);
    }
}
