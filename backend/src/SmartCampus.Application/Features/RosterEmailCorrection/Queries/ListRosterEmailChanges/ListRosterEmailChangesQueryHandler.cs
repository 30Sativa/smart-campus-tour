using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.RosterEmailCorrection.Models;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Queries.ListRosterEmailChanges;

public sealed class ListRosterEmailChangesQueryHandler(IRosterEmailChangeRepository repository)
    : IRequestHandler<ListRosterEmailChangesQuery, IReadOnlyList<RosterEmailChangeView>>
{
    public async Task<IReadOnlyList<RosterEmailChangeView>> Handle(ListRosterEmailChangesQuery query, CancellationToken ct)
    {
        return await repository.ListAsync(query.RegistrationId, query.RepresentativeOwner, query.State, ct);
    }
}
