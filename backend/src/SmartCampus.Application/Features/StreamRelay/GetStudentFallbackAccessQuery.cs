using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// ADR-0063: a relay token for the Tour's fallback video, asked by the Student page when the live picture is lost.
/// Same session rules as the live token; the Tour must be RUNNING and have a fallback video. Read-only: not an ICommand.
/// </summary>
public sealed record GetStudentFallbackAccessQuery(Guid TourId, string? SessionToken) : IRequest<StreamAccess>;
