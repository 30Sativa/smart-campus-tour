namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record MapRetirementTour(Guid TourId, string Name, DateTimeOffset ScheduledStartAt, string State);
