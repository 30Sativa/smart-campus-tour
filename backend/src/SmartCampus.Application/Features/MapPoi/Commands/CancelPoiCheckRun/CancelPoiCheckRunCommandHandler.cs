using MediatR;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.CancelPoiCheckRun;

public sealed class CancelPoiCheckRunCommandHandler(
    IPoiCheckRunRepository poiCheckRuns,
    IRobotCommandRepository robotCommands,
    TimeProvider clock,
    PoiCheckRunJournal journal)
    : IRequestHandler<CancelPoiCheckRunCommand, PoiCheckRunView>
{
    public const string CancelledByStaffReason = "CANCELLED_BY_STAFF";

    public async Task<PoiCheckRunView> Handle(CancelPoiCheckRunCommand command, CancellationToken ct)
    {
        // The command before the run, as a poll and a report take them; the other order deadlocks with them.
        var known = await poiCheckRuns.FindByIdAsync(command.RunId, ct)
            ?? throw new NotFoundException("POI check run", command.RunId);
        var goTo = await robotCommands.LockAsync(known.RobotCommandId, ct);
        var run = await poiCheckRuns.LockByIdAsync(command.RunId, ct)
            ?? throw new NotFoundException("POI check run", command.RunId);

        if (!run.IsOpen)
            throw new ConflictException("Lượt kiểm tra không còn ở trạng thái đang chạy.", "RUN_NOT_ACTIVE");

        var now = clock.GetUtcNow();
        if (goTo is not null && goTo.IsOpen)
        {
            if (goTo.State == RobotCommandStates.Pending)
            {
                goTo.Expire(now, CancelledByStaffReason);
            }
            else if (goTo.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted &&
                     await robotCommands.LockOpenCancelOfAsync(goTo.Id, ct) is null)
            {
                robotCommands.Add(RobotCommand.CancelOf(goTo, now, command.ActorUserId));
            }
        }

        run.Fail(PoiCheckRunStatuses.Cancelled, CancelledByStaffReason, "Kỹ thuật viên đã hủy lượt kiểm tra.", now);
        journal.Record(run, now, command.ActorUserId);
        return PoiCheckRunMapper.ToView(run);
    }
}
