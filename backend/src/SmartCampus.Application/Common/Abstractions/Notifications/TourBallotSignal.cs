using SmartCampus.Application.Features.Tours.Models;
using SmartCampus.Application.Features.Tours.Voting;

namespace SmartCampus.Application.Common.Abstractions.Notifications;

/// <summary>
/// A ballot as Staff see it right after a vote committed: the counts without anyone's own vote, the leader by the
/// decision rule (ADR-0065 rule 6), how many votes were cast and how many Viewers are in the room. Pushed to the Staff
/// consoles on <c>/hubs/operations</c> as <c>BallotUpdated</c> so the vote panel moves at once instead of at the next
/// poll. A hint like <c>TourUpdated</c>: may be coalesced or lost; the Tour API stays the source of truth.
/// </summary>
public sealed record TourBallotSignal(Guid TourId, TourBallotView Ballot, Guid? LeadingStopId, int VotesCast,
    TourViewerPresence? Viewers, DateTimeOffset At);
