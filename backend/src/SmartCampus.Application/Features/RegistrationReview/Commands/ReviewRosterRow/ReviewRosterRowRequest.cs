namespace SmartCampus.Application.Features.RegistrationReview.Commands.ReviewRosterRow;

public sealed record ReviewRosterRowRequest(Guid RequestId, string ExpectedRegistrationRowVersion,
    string ExpectedTourRowVersion, string ExpectedRowVersion, string? Reason = null);
