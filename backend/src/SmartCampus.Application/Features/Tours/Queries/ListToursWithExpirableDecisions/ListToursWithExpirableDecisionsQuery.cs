using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Queries.ListToursWithExpirableDecisions;

/// <summary>Tours past T-24h with undecided items, unlocked. Each is decided again under its Tour lock.</summary>
public sealed record ListToursWithExpirableDecisionsQuery : IQuery<IReadOnlyList<Guid>>;
