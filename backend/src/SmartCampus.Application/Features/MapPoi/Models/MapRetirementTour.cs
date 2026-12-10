using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record MapRetirementTour(Guid TourId, string Name, DateTimeOffset ScheduledStartAt, string State);
