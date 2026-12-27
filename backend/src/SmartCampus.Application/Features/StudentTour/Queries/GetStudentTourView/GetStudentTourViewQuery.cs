using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourView;

/// <summary>Route and progress for the invited Student page (docs/architecture.md §3.2.3). Read-only.</summary>
public sealed record GetStudentTourViewQuery(Guid TourId, string? SessionToken) : IQuery<StudentTourView>;
