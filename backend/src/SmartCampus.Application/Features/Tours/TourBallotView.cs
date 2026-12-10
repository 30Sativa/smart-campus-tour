using System.Text.Json;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// The ballot of the POI the robot is at (ADR-0065). <see cref="Decision"/> is null while the ballot is open;
/// <see cref="MyVote"/> is the caller's roster row's choice, always null for Staff. <see cref="Paused"/> is set only in the
/// Student view: the ballot is open but Viewers may not vote while the Tour plays the fallback video (ADR-0075 update
/// 2026-12-02); votes cast before the switch still count.
/// </summary>
public sealed record TourBallotView(Guid StopVisitId, bool Open, DateTimeOffset? ClosesAt, IReadOnlyList<TourBallotCandidate> Candidates,
    Guid? MyVote, IReadOnlyList<TourBallotLock> Locked, TourBallotDecision? Decision, bool Paused = false);
