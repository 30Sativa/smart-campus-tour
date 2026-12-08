using MediatR;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Speech;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Tours;

namespace SmartCampus.Application.Features.StudentTour;

/// <summary>Route and progress for the invited Student page (docs/architecture.md §3.2.3). Read-only.</summary>
public sealed record GetStudentTourViewQuery(Guid TourId, string? SessionToken) : IQuery<StudentTourView>;
