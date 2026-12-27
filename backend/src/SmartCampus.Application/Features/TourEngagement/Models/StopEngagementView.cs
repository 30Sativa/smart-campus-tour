namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>
/// One stop of the Tour in planned order. <see cref="VisitOrder"/> is the order it was reached; <see cref="ActualDwellSeconds"/>
/// runs from arrival to departure. <see cref="BallotVoters"/> voted in the ballot held at this stop, <see cref="VotesReceived"/>
/// chose this stop in any ballot, and <see cref="ViewersLeft"/> left the Tour while the robot was here.
/// </summary>
public sealed record StopEngagementView(Guid StopId, Guid PoiId, string Name, int PlannedOrder, int? VisitOrder, string Outcome,
    DateTimeOffset? ArrivedAt, int? ActualDwellSeconds, int PlannedDwellSeconds, int Questions, int BallotVoters, int VotesReceived,
    int ViewersLeft, IReadOnlyList<string> Signals, int? DwellDifferenceSeconds = null, bool BallotOpened = false,
    bool EligibleAsVoteCandidate = false);
