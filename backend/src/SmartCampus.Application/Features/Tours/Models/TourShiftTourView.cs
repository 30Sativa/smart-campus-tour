namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>A Tour occupying a shift or day that Admin may want to close.</summary>
public sealed record TourShiftTourView(Guid Id, string Name, DateTimeOffset ScheduledStartAt, string State, bool IsShortNotice,
    DateTimeOffset RegistrationClosesAt);
