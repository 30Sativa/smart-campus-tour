using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Queries.ListAutoAdvanceDue;

/// <summary>Tours whose automatic departure looks due, unlocked; each is decided again under its lock.</summary>
public sealed record ListAutoAdvanceDueQuery : IQuery<IReadOnlyList<Guid>>;
