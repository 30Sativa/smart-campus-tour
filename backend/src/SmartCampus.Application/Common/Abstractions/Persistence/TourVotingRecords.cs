using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary><see cref="CountedRowIds"/>: the roster rows among <see cref="Votes"/> still active, accepted and unrevoked.</summary>
public sealed record TourVotingRecords(IReadOnlyList<TourStopVisit> Visits, IReadOnlyList<TourStopLock> ActiveLocks,
    IReadOnlyList<TourStopVote> Votes, IReadOnlySet<Guid> CountedRowIds);
