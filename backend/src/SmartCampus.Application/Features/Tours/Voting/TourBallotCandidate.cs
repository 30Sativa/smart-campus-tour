namespace SmartCampus.Application.Features.Tours.Voting;

/// <summary>One candidate of the ballot at the current POI; <see cref="PoiId"/> is the id the Student stop list uses.</summary>
public sealed record TourBallotCandidate(Guid StopId, Guid PoiId, string Name, int Votes);
