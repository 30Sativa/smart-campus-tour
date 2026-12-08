using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.StreamRelay;

/// <summary>
/// ADR-0055: a relay token for the Student page. Same session rules as the Tour view; the Tour must use the relay's
/// robot and be RUNNING or in its waiting room. Read-only: not an ICommand, so no SQL transaction runs.
/// </summary>
public sealed record GetStudentStreamAccessQuery(Guid TourId, string? SessionToken) : IRequest<StreamAccess>;
