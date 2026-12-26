namespace SmartCampus.Application.Features.Tours.Scheduling;

public sealed record TourReservationHold(string TourName, DateTimeOffset StartsAt, DateTimeOffset EndsAt);
