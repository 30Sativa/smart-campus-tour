using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Queries;

public sealed record ListRosterEmailChangesQuery(Guid? RegistrationId, Guid? RepresentativeOwner, string? State)
    : IQuery<IReadOnlyList<RosterEmailChangeView>>;
