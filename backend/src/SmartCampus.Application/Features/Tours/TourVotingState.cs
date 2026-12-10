using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>What a voting Tour has stored about its POIs, with the locked set the caller may extend before deciding.</summary>
internal sealed class TourVotingState(Tour tour, RouteRevision revision, IReadOnlyList<RouteRevisionStop> stops, TourVotingRecords records)
{
    public Tour Tour => tour;
    public RouteRevision Revision => revision;
    public IReadOnlyList<RouteRevisionStop> Stops => stops;
    public TourVotingRecords Records => records;
    public List<TourStopVisit> Visits { get; } = records.Visits.ToList();
    public HashSet<Guid> Locked { get; } = records.ActiveLocks.Select(item => item.RouteRevisionStopId).ToHashSet();
    public TourStopVisit? Current => Visits.SingleOrDefault(visit => visit.Id == tour.CurrentStopVisitId);

    /// <summary>Read from TourStopVisits, never inferred from StopOrder, so it holds after a restart.</summary>
    public HashSet<Guid> Visited => Visits.Select(visit => visit.RouteRevisionStopId).ToHashSet();

    public IReadOnlyList<NextStopOption> Options => stops.Select(stop => new NextStopOption(stop.Id, stop.StopOrder)).ToList();

    /// <summary>The stop each counted roster row chose in the current ballot; cleared votes and revoked rows are left out.</summary>
    public IEnumerable<Guid> CountedVotes => records.Votes
        .Where(vote => vote.RouteRevisionStopId is not null && records.CountedRowIds.Contains(vote.RosterRowId))
        .Select(vote => vote.RouteRevisionStopId!.Value);

    public bool IsCandidate(Guid stopId) => stops.Any(stop => stop.Id == stopId) && !Visited.Contains(stopId) && !Locked.Contains(stopId);
    public RouteRevisionStop Stop(Guid stopId) => stops.Single(stop => stop.Id == stopId);
}
