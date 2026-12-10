using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.RecoverTourAfterRestart;

public sealed class ListRunningToursQueryHandler(ITourManagementRepository repository) : IRequestHandler<ListRunningToursQuery, IReadOnlyList<Guid>>
{
    public Task<IReadOnlyList<Guid>> Handle(ListRunningToursQuery query, CancellationToken ct) => repository.ListRunningTourIdsAsync(ct);
}
