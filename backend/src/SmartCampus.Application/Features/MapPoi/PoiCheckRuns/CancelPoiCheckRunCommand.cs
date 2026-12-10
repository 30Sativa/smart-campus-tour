using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record CancelPoiCheckRunCommand(Guid RunId, Guid ActorUserId) : ITourMutationCommand<PoiCheckRunView>;

public sealed class CancelPoiCheckRunCommandValidator : AbstractValidator<CancelPoiCheckRunCommand>
{
    public CancelPoiCheckRunCommandValidator()
    {
        RuleFor(c => c.RunId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}

public sealed class CancelPoiCheckRunCommandHandler(
    IPoiCheckRunRepository poiCheckRuns,
    ITourManagementRepository tourManagement,
    TimeProvider clock,
    ITechnicalNavAndPoiCheckNotifier? notifier = null)
    : IRequestHandler<CancelPoiCheckRunCommand, PoiCheckRunView>
{
    public const string CancelledByStaffReason = "CANCELLED_BY_STAFF";

    public async Task<PoiCheckRunView> Handle(CancelPoiCheckRunCommand command, CancellationToken ct)
    {
        var run = await poiCheckRuns.LockByIdAsync(command.RunId, ct)
            ?? throw new NotFoundException("POI check run", command.RunId);

        if (!PoiCheckRunStatuses.IsOpen(run.Status))
            throw new ConflictException("Lượt kiểm tra không còn ở trạng thái đang chạy.", "RUN_NOT_ACTIVE");

        var now = clock.GetUtcNow();
        var goTo = await tourManagement.LockCommandAsync(run.RobotCommandId, ct);
        if (goTo is not null && goTo.IsOpen)
        {
            if (goTo.State == RobotCommandStates.Pending)
            {
                goTo.Expire(now, CancelledByStaffReason);
            }
            else if (goTo.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted &&
                     await poiCheckRuns.LockOpenPoiCheckCancelAsync(goTo.Id, ct) is null)
            {
                poiCheckRuns.Add(RobotCommand.CancelOfPoiCheck(goTo, now, command.ActorUserId));
            }
        }

        run.Status = PoiCheckRunStatuses.Cancelled;
        run.Result = PoiCheckRunResults.Fail;
        run.FailureCode = CancelledByStaffReason;
        run.FailureMessage = "Kỹ thuật viên đã hủy lượt kiểm tra.";
        run.FinishedAt = now;

        poiCheckRuns.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            RobotId = run.PhysicalRobotId,
            Action = "POI_CHECK_RUN_CANCELLED",
            EntityType = "PoiCheckRun",
            EntityId = run.Id.ToString("D"),
            ResultCode = CancelledByStaffReason,
            OccurredAt = now
        });

        notifier?.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);
        return PoiCheckRunMapper.ToView(run);
    }
}
