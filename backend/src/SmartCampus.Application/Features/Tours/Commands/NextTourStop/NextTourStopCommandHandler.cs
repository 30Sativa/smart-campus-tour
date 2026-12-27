using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Application.Features.Tours.Voting;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.NextTourStop;

/// <summary>
/// The Operator leaves the current POI (ADR-0043 D12): closes the visit once, then sends the next leg, or completes the Tour
/// when the route ends at its last POI. From the start of a Tour opened with HoldAtStart it is the departure: the first
/// leg, which also needs the four on-site confirmations. Movement checks apply only when a new command is created. The
/// robot itself turns the head to the front when the new leg starts (ADR-0045 addendum 14/11/2026).
/// </summary>
public sealed class NextTourStopCommandHandler(ITourManagementRepository repository, IRobotCommandRepository robotCommands, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, TourStartPreflight preflight, FleetCommandSettings settings,
    TimeProvider clock, ITourVoteRepository votes)
    : IRequestHandler<NextTourStopCommand, TourMutationResult>
{
    public async Task<TourMutationResult> Handle(NextTourStopCommand command, CancellationToken ct)
    {
        var fingerprint = TourRequestReceipt.Fingerprint(TourLifecycleEvents.Next, command.Id, command.Request.Confirmation);
        var replay = await TourRequestReceipt.ReplayAsync(repository, command.Actor, command.Request.RequestId,
            TourLifecycleEvents.Next, command.Id, fingerprint, ct);
        if (replay.HasValue) return new(replay.Value);

        var tour = await registrations.LockTourAsync(command.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        if (tour.OperatorUserId != command.Actor)
            throw new ForbiddenException("Chỉ người vận hành được giao cho Tour mới đi tiếp được.");
        RowVersionToken.EnsureCurrent(tour.RowVersion, command.Request.ExpectedRowVersion);
        if (!tour.CanAdvance)
            throw new ConflictException("Chỉ đi tiếp khi Tour đang chạy bình thường và đang quan sát tại POI.", "TOUR_STATE_INVALID");
        var robotId = tour.AssignedRobotId!.Value;
        if (await robotCommands.HasOpenAsync(robotId, ct))
            throw new ConflictException("Robot còn lệnh đang mở.", "TOUR_COMMAND_OPEN");

        var revision = await revisions.FindRevisionAsync(tour.RouteRevisionId!.Value, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên bản tuyến.");
        var departing = tour.CurrentStep == TourRuntime.Initializing;
        var now = clock.GetUtcNow();
        // ADR-0065: on a voting route this closes the ballot and stores the decision in this transaction.
        var (target, blocked) = await TourVoting.NextAsync(repository, votes, tour, revision,
            await revisions.GetStopsAsync(revision.Id, ct), command.Actor, now, ct);
        if (blocked) throw TourVoting.AllLocked();

        var map = await revisions.GetMapAsync(revision.MapVersionId, ct) ?? throw new NotFoundException("Không tìm thấy phiên bản bản đồ.");
        Robot? robot = null;
        if (target is not null)
        {
            robot = await TourTarget.FindReservedRobotAsync(revisions, robotId, ct)
                ?? throw new NotFoundException("Không tìm thấy robot của Tour.");
            var checks = await preflight.EvaluateMovementAsync(tour, robot, map, ct, command.Request.Confirmation,
                includeConfirmation: departing);
            if (checks.BlockedBy.Count > 0)
                throw new ConflictException("Chưa đủ điều kiện để robot di chuyển.", TourStartPreflight.MovementFailedCode,
                    checks: checks.Checks, blockedBy: checks.BlockedBy);
        }

        if (departing)
            repository.AddEvent(new TourEvent
            {
                TourId = tour.Id, EventType = TourLifecycleEvents.Departed, OccurredAt = now, RobotId = robotId,
                RouteId = tour.ActiveRouteId, ActorUserId = command.Actor
            });
        await TourAdvance.GoAsync(repository, robotCommands, settings, tour, map, target, command.Actor, now, ct);
        TourRequestReceipt.Append(repository, tour, command.Actor, command.Request.RequestId,
            TourLifecycleEvents.Next, fingerprint, now, "state");
        return new(tour.Id);
    }
}
