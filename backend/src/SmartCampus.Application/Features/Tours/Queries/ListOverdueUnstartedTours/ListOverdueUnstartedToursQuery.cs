using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Queries.ListOverdueUnstartedTours;

/// <summary>SCHEDULED/READY Tours whose robot hold looks over, unlocked. Each is decided again under its Tour lock.</summary>
public sealed record ListOverdueUnstartedToursQuery : IQuery<IReadOnlyList<Guid>>;
