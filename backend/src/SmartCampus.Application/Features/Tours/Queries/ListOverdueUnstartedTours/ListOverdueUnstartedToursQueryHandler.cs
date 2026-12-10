using System.Text.Json;
using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.AutoCancelOverdueTour;

public sealed class ListOverdueUnstartedToursQueryHandler(ITourManagementRepository repository, FleetCommandSettings settings, TimeProvider clock)
    : IRequestHandler<ListOverdueUnstartedToursQuery, IReadOnlyList<Guid>>
{
    public Task<IReadOnlyList<Guid>> Handle(ListOverdueUnstartedToursQuery query, CancellationToken ct) =>
        repository.ListOverdueUnstartedTourIdsAsync(clock.GetUtcNow(), settings.StartLateLimit, ct);
}
