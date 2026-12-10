using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>A Tour occupying a shift or day that Admin may want to close.</summary>
public sealed record TourShiftTourView(Guid Id, string Name, DateTimeOffset ScheduledStartAt, string State, bool IsShortNotice,
    DateTimeOffset RegistrationClosesAt);
