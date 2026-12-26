namespace SmartCampus.Application.Features.Tours.Voting;

/// <summary>Why a POI was chosen as the next stop of a voting route (ADR-0065 rule 6).</summary>
public static class NextStopReasons
{
    public const string Vote = "VOTE";
    public const string TieDefault = "TIE_DEFAULT";
    public const string NoVotes = "NO_VOTES";
    public const string LockedFallback = "LOCKED_FALLBACK";
    public const string SingleCandidate = "SINGLE_CANDIDATE";
}
