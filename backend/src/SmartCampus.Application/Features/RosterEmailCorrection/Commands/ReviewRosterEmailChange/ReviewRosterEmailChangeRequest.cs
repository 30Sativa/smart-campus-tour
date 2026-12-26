namespace SmartCampus.Application.Features.RosterEmailCorrection.Commands.ReviewRosterEmailChange;

public sealed record ReviewRosterEmailChangeRequest(Guid RequestId, string ExpectedRequestRowVersion,
    string ExpectedTourRowVersion, string ExpectedRegistrationRowVersion, string ExpectedRowVersion,
    string? Reason = null);
