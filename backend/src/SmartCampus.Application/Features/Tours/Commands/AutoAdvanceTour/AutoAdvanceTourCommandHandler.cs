using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Application.Features.Tours.Voting;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.AutoAdvanceTour;

/// <summary>
/// The automatic Next: only on a NORMAL Tour observing at a POI whose dwell has ended, once per visit, and only when every
/// movement check passes, the Operator's console connection included. A blocked attempt moves nothing and is not repeated:
/// the robot must never leave minutes after the time the Operator expected. The Operator can always press Next.
/// </summary>
public sealed class AutoAdvanceTourCommandHandler(ITourManagementRepository repository, IRobotCommandRepository robotCommands, IRegistrationRepository registrations,
    IRouteRevisionRepository revisions, TourStartPreflight preflight, FleetCommandSettings settings,
    ITourAutoAdvanceStore store, TimeProvider clock, ITourVoteRepository votes) : IRequestHandler<AutoAdvanceTourCommand, bool>
{
    public const string NotReadyReason = "AUTO_ADVANCE_BLOCKED";

    public static bool IsDue(Tour tour, DateTimeOffset now) =>
        tour.CanAdvance && tour.CurrentStep == TourRuntime.Observing && tour.CurrentStopVisitId is not null &&
        tour.StopVisitClosedAt is null && tour.DwellDeadlineAt is { } deadline && deadline <= now;

    public async Task<bool> Handle(AutoAdvanceTourCommand command, CancellationToken ct)
    {
        if (!store.IsEnabled(command.TourId)) return false;
        var tour = await registrations.LockTourAsync(command.TourId, ct);
        var now = clock.GetUtcNow();
        if (tour is null || !IsDue(tour, now) || !store.TryClaim(tour.CurrentStopVisitId!.Value)) return false;

        var robotId = tour.AssignedRobotId!.Value;
        var revision = await revisions.FindRevisionAsync(tour.RouteRevisionId!.Value, ct);
        var map = revision is null ? null : await revisions.GetMapAsync(revision.MapVersionId, ct);
        if (revision is null || map is null) return Blocked(tour, robotId, "Không đọc được tuyến của Tour.", now);
        // ADR-0065: the dwell ended, so a voting route closes its ballot here and goes to the decided POI.
        var (target, locked) = await TourVoting.NextAsync(repository, votes, tour, revision,
            await revisions.GetStopsAsync(revision.Id, ct), null, now, ct);
        if (locked) return Blocked(tour, robotId, TourVoteCodes.AllRemainingLocked, now);
        Robot? robot = null;
        if (target is not null)
        {
            if (await robotCommands.HasOpenAsync(robotId, ct)) return Blocked(tour, robotId, "Robot còn lệnh đang mở.", now);
            robot = await TourTarget.FindReservedRobotAsync(revisions, robotId, ct);
            if (robot is null) return Blocked(tour, robotId, "Không tìm thấy robot của Tour.", now);
            var checks = await preflight.EvaluateMovementAsync(tour, robot, map, ct);
            if (checks.BlockedBy.Count > 0) return Blocked(tour, robotId, string.Join(',', checks.BlockedBy), now);
        }
        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = TourLifecycleEvents.AutoAdvanced, OccurredAt = now, RobotId = robotId,
            RouteId = tour.ActiveRouteId, StopVisitId = tour.CurrentStopVisitId
        });
        await TourAdvance.GoAsync(repository, robotCommands, settings, tour, map, target, null, now, ct);
        return true;
    }

    private bool Blocked(Tour tour, Guid robotId, string reason, DateTimeOffset now)
    {
        store.SetBlocked(tour.Id, tour.CurrentStopVisitId!.Value, reason);
        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = TourLifecycleEvents.AutoAdvanceBlocked, OccurredAt = now, RobotId = robotId,
            RouteId = tour.ActiveRouteId, StopVisitId = tour.CurrentStopVisitId, ReasonCode = NotReadyReason, ReasonNote = reason
        });
        return true;
    }
}
