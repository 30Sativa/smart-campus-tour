using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>
/// A Viewer votes for the next POI (ADR-0065 rule 5). The vote belongs to the session's roster row, not the browser: one
/// per row per ballot, changed in place until the ballot closes. Under the Tour root lock, so it never lands after the
/// ballot was closed by Next, a lock or the deadline. While the Tour plays the fallback video (ADR-0075) an open ballot
/// refuses every vote with <c>VOTE_PAUSED</c>; the switch takes the same lock, so no vote lands after it.
/// </summary>
public sealed record CastStudentVoteCommand(Guid TourId, string? SessionToken, Guid StopVisitId, Guid StopId)
    : ITourMutationCommand<TourBallotView>;
