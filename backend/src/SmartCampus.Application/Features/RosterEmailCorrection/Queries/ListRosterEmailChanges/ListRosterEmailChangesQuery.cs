using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.RosterEmailCorrection.Models;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Queries.ListRosterEmailChanges;

public sealed record ListRosterEmailChangesQuery(Guid? RegistrationId, Guid? RepresentativeOwner, string? State)
    : IQuery<IReadOnlyList<RosterEmailChangeView>>;
