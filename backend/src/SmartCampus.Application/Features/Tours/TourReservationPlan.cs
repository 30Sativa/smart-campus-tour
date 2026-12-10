using System.Globalization;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// The estimated length a reservation is sized with. The schema still has a NOT NULL MeasuredDurationSeconds column;
/// it receives the same estimate until a later schema version drops it.
/// </summary>
public sealed record TourReservationPlan(int MeasuredDurationSeconds, int ExpectedDurationSeconds);
