using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

public static class TourVoteCodes
{
    public const string VoteClosed = "VOTE_CLOSED";
    public const string CandidateInvalid = "VOTE_CANDIDATE_INVALID";
    /// <summary>The ballot is open, but the Tour plays the fallback video, so Viewers may not vote (ADR-0075).</summary>
    public const string VotePaused = "VOTE_PAUSED";
    public const string AllRemainingLocked = "ALL_REMAINING_STOPS_LOCKED";
    public const string SkipNotAllowed = "SKIP_NOT_ALLOWED";
    public const string StopLockInvalid = "STOP_LOCK_INVALID";
}
