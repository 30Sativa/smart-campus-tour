using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.Tours.Queries.ListRunningTours;

public sealed record ListRunningToursQuery : IQuery<IReadOnlyList<Guid>>;
