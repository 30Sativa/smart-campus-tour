namespace SmartCampus.Application.Features.Tours.Scheduling;

/// <summary>A shift on one campus day.</summary>
public sealed record TourShiftOnDay(DateOnly Date, TourShift Shift);
