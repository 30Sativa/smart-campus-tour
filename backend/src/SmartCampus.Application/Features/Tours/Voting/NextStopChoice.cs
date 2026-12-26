namespace SmartCampus.Application.Features.Tours.Voting;

/// <summary><see cref="Counts"/> lists every candidate in StopOrder, with zero for those nobody voted for.</summary>
public sealed record NextStopChoice(NextStopOutcome Outcome, Guid? WinnerStopId, string? Reason, int WinnerVotes,
    IReadOnlyList<NextStopCount> Counts);
