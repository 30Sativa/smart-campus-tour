using System.Text.Json;
using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.ExpirePendingDecisions;

public sealed class ListToursWithExpirableDecisionsQueryHandler(ITourManagementRepository repository, TimeProvider clock)
    : IRequestHandler<ListToursWithExpirableDecisionsQuery, IReadOnlyList<Guid>>
{
    public Task<IReadOnlyList<Guid>> Handle(ListToursWithExpirableDecisionsQuery query, CancellationToken ct) =>
        repository.ListToursWithExpirableDecisionsAsync(clock.GetUtcNow(), ct);
}
