namespace SmartCampus.Application.Features.Tours.Voting;

public sealed record TourBallotLock(Guid StopId, string Name, string Reason);
