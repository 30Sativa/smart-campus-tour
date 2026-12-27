namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands.RequestRosterEmailChange;

public sealed record RequestRosterEmailChangeRequest(Guid RequestId, string ProposedEmail,
    string ExpectedTourRowVersion, string ExpectedRegistrationRowVersion, string ExpectedRowVersion);
