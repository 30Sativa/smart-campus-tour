using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands.RequestRosterEmailChange;

public sealed record RequestRosterEmailChangeCommand(Guid RegistrationId, Guid RowId, Guid RepresentativeUserId,
    RequestRosterEmailChangeRequest Request) : IRegistrationMutationCommand<Guid>;
