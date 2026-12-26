namespace SmartCampus.Application.Features.Tours.Models;

public sealed record TourSlotDay(DateOnly Date, IReadOnlyList<TourSlotView> Slots);
