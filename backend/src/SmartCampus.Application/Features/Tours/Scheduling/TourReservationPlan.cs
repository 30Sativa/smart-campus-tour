namespace SmartCampus.Application.Features.Tours.Scheduling;

/// <summary>
/// The estimated length a reservation is sized with. The schema still has a NOT NULL MeasuredDurationSeconds column;
/// it receives the same estimate until a later schema version drops it.
/// </summary>
public sealed record TourReservationPlan(int MeasuredDurationSeconds, int ExpectedDurationSeconds);
