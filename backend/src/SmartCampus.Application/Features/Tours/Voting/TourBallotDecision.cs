namespace SmartCampus.Application.Features.Tours.Voting;

public sealed record TourBallotDecision(Guid StopId, string Name, string Reason, int Votes);
