using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>One shift on one day: <see cref="Time"/> is the Tour start, the reservation is the whole shift.</summary>
public sealed record TourSlotView(string Time, DateTimeOffset StartsAt, bool Available, string? ReasonCode, string? Reason,
    DateTimeOffset? ReservationStartsAt, DateTimeOffset? ReservationEndsAt, DateTimeOffset RegistrationClosesAt,
    string ShiftCode, string ShiftName, int MaxDurationSeconds);
