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

namespace SmartCampus.Application.Features.Tours.Commands.RetryTourLeg;

/// <summary>
/// A new leg to the same target after a leg that is known to have ended or never reached the robot (EXPIRED) (ADR-0043), and
/// the Operator's Resume of a paused leg. Never from an UNKNOWN or RECONCILED
/// command: the old goal may still run. The movement checks include executionIdle and mapContextMatches, so a BUSY or
/// MAP_MISMATCH rejection cannot retry in a loop.
/// </summary>
public sealed class RetryTourLegCommandHandler(ITourManagementRepository repository, IRobotCommandRepository robotCommands, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, TourStartPreflight preflight, FleetCommandSettings settings, TimeProvider clock,
    ITourVoteRepository votes)
    : IRequestHandler<RetryTourLegCommand, TourMutationResult>
{
    public async Task<TourMutationResult> Handle(RetryTourLegCommand command, CancellationToken ct)
    {
        var fingerprint = TourRequestReceipt.Fingerprint(TourLifecycleEvents.LegRetried, command.Id);
        var replay = await TourRequestReceipt.ReplayAsync(repository, command.Actor, command.Request.RequestId,
            TourLifecycleEvents.LegRetried, command.Id, fingerprint, ct);
        if (replay.HasValue) return new(replay.Value);

        var tour = await registrations.LockTourAsync(command.Id, ct) ?? throw new NotFoundException("Không tìm thấy Tour.");
        if (tour.OperatorUserId != command.Actor)
            throw new ForbiddenException("Chỉ người vận hành được giao cho Tour mới thử lại chặng được.");
        RowVersionToken.EnsureCurrent(tour.RowVersion, command.Request.ExpectedRowVersion);
        var previous = tour.CurrentLegId is { } legId ? await robotCommands.FindLegGoToAsync(legId, ct) : null;
        if (!CanRetry(tour, previous))
            throw new ConflictException("Chỉ thử lại được chặng đã kết thúc thật sự với FAILED, bị từ chối, hoặc hết hạn khi robot chưa nhận.", "TOUR_RETRY_NOT_ALLOWED");

        var robotId = tour.AssignedRobotId!.Value;
        var revision = await revisions.FindRevisionAsync(tour.RouteRevisionId!.Value, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên bản tuyến.");
        var map = await revisions.GetMapAsync(revision.MapVersionId, ct) ?? throw new NotFoundException("Không tìm thấy phiên bản bản đồ.");
        var robot = await TourTarget.FindReservedRobotAsync(revisions, robotId, ct) ?? throw new NotFoundException("Không tìm thấy robot của Tour.");
        var checks = await preflight.EvaluateMovementAsync(tour, robot, map, ct);
        if (checks.BlockedBy.Count > 0)
            throw new ConflictException("Chưa đủ điều kiện để robot di chuyển.", TourStartPreflight.MovementFailedCode,
                checks: checks.Checks, blockedBy: checks.BlockedBy);

        var now = clock.GetUtcNow();
        // ADR-0065 rule 8: on a voting route a leg to a POI goes to the visit's decision, re-chosen if its target was locked
        // while the leg was stopped; the decision is stored in this transaction, under the Tour lock.
        var (target, blocked) = await TourVoting.RetryAsync(repository, votes, tour, revision,
            await revisions.GetStopsAsync(revision.Id, ct), command.Actor, now, ct);
        if (blocked) throw TourVoting.AllLocked();
        tour.ClearAssistance(now);
        TourLegDispatch.Begin(repository, robotCommands, settings, tour, robotId, map, target, command.Actor, now);
        TourRequestReceipt.Append(repository, tour, command.Actor, command.Request.RequestId,
            TourLifecycleEvents.LegRetried, fingerprint, now, "state");
        return new(tour.Id);
    }

    /// <summary>
    /// The reason must match how the leg really ended; shared with the Tour detail. An EXPIRED GoTo was never delivered, so
    /// the robot provably never received it: it expired with fresh telemetry (<c>CommandExpired</c>) or stale telemetry
    /// (<c>RobotDisconnected</c>, where <c>telemetryFresh</c> blocks the retry until the robot is heard again).
    /// </summary>
    internal static bool CanRetry(Tour tour, RobotCommand? previous) => tour.CanRetryLeg(previous);
}
