using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.CreateTour;

public sealed record CreateTourRequest(Guid RequestId, CreateTourInput Configuration);
