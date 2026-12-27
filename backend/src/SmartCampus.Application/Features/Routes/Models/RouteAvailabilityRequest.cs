namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteAvailabilityRequest(Guid RequestId, string ExpectedRowVersion);
