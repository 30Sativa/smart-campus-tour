using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Voting;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Execution;

/// <summary>
/// What an ARRIVED leg does to its Tour: the end leg completes it, a POI leg opens a visit. The robot's result applies it,
/// and so does the Operator's continue after a backend restart when the result came in while the Tour waited (ADR-0087).
/// The caller holds the Tour root lock.
/// </summary>
internal static class TourLegArrival
{
    public static async Task ApplyAsync(ITourManagementRepository repository, IRouteRevisionRepository revisions, ITourVoteRepository votes,
        Tour tour, RobotCommand command, Guid? actor, DateTimeOffset now, CancellationToken ct)
    {
        if (command.LegKind == RobotLegKinds.ToEnd)
        {
            await TourLegDispatch.CompleteAsync(repository, tour, command.RobotId, actor, now, ct);
            return;
        }
        var stops = await revisions.GetStopsAsync(tour.RouteRevisionId!.Value, ct);
        var stop = stops.Single(item => item.Id == command.RouteRevisionStopId);
        // The robot turns its head to the POI's camera preset by itself (ADR-0045 addendum 14/11/2026).
        tour.ArriveAtStop(stop.Id, now.AddSeconds(stop.DwellSeconds), now);
        // ADR-0071: the arrival of this visit, so the engagement report can place questions and departures at the POI.
        repository.AddEvent(new TourEvent
        {
            TourId = tour.Id, EventType = TourLifecycleEvents.StopArrived, OccurredAt = now, RobotId = command.RobotId,
            RouteId = tour.ActiveRouteId, LegId = command.LegId, LegKind = command.LegKind, CommandId = command.Id,
            StopVisitId = tour.CurrentStopVisitId, TargetStopOrder = stop.StopOrder,
            DataJson = JsonSerializer.Serialize(new { stopId = stop.Id })
        });
        // ADR-0065: a voting Tour records the visit and opens its ballot here.
        if (await revisions.FindRevisionAsync(tour.RouteRevisionId.Value, ct) is { ViewerChoosesNextStop: true } revision)
            await TourVoting.ArriveAsync(repository, votes, tour, revision, stops, stop.Id, now, ct);
    }
}
