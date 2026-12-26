using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.UpdateTour;

public sealed record UpdateTourRequest(Guid RequestId, string ExpectedRowVersion, string? ExpectedRouteVersion, TourInput Configuration);
