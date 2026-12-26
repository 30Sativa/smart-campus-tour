using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.ContinueTourAfterRestart;

/// <summary>
/// ADR-0087: after a backend restart the Operator takes the Tour back from what is stored, with no command and no movement:
/// at the start with no leg, or after the current leg ARRIVED. An arrival reported while the Tour waited is applied now,
/// as the result would have applied it (a POI visit opens, or the end leg completes the Tour). A leg that ended otherwise
/// is Retry's; an open, UNKNOWN or RECONCILED leg is refused, since the robot may still be driving it.
/// </summary>
public sealed class ContinueTourAfterRestartCommandHandler(ITourManagementRepository repository, IRobotCommandRepository robotCommands, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, TimeProvider clock, ITourVoteRepository votes)
    : IRequestHandler<ContinueTourAfterRestartCommand, TourMutationResult>
{
    public async Task<TourMutationResult> Handle(ContinueTourAfterRestartCommand command, CancellationToken ct)
    {
        var fingerprint = TourRequestReceipt.Fingerprint(TourLifecycleEvents.ContinuedAfterRestart, command.Id);
        var replay = await TourRequestReceipt.ReplayAsync(repository, command.Actor, command.Request.RequestId,
            TourLifecycleEvents.ContinuedAfterRestart, command.Id, fingerprint, ct);
        if (replay.HasValue) return new(replay.Value);

        var tour = await registrations.LockTourAsync(command.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        if (tour.OperatorUserId != command.Actor)
            throw new ForbiddenException("Chỉ người vận hành được giao cho Tour mới tiếp tục Tour được.");
        RowVersionToken.EnsureCurrent(tour.RowVersion, command.Request.ExpectedRowVersion);
        var current = tour.CurrentLegId is { } legId ? await robotCommands.FindLegGoToAsync(legId, ct) : null;
        if (!tour.CanContinueAfterRestart(current))
            throw new ConflictException(NotAllowedMessage, NotAllowedCode);

        var now = clock.GetUtcNow();
        var arrival = current is not null && tour.HasArrivalToApply(current);
        tour.ClearAssistance(now);
        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = TourLifecycleEvents.ContinuedAfterRestart, OccurredAt = now, RobotId = tour.AssignedRobotId,
            RouteId = tour.ActiveRouteId, LegId = current?.LegId, LegKind = current?.LegKind, CommandId = current?.Id,
            ActorUserId = command.Actor, ReasonCode = current?.State
        });
        if (arrival) await TourLegArrival.ApplyAsync(repository, revisions, votes, tour, current!, command.Actor, now, ct);
        TourRequestReceipt.Append(repository, tour, command.Actor, command.Request.RequestId,
            TourLifecycleEvents.ContinuedAfterRestart, fingerprint, now, "state");
        return new(tour.Id);
    }

    public const string NotAllowedCode = "TOUR_CONTINUE_NOT_ALLOWED";
    public const string NotAllowedMessage =
        "Chỉ tiếp tục được Tour cần hỗ trợ vì máy chủ khởi động lại, khi robot đang ở điểm xuất phát hoặc đã báo tới đích của chặng.";
}
