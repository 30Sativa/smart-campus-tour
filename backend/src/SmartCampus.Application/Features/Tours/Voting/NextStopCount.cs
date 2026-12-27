namespace SmartCampus.Application.Features.Tours.Voting;

/// <summary>Votes for one candidate.</summary>
public sealed record NextStopCount(Guid StopId, int Votes);
