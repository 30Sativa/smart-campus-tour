using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>A robot hold still in force.</summary>
public sealed record ScheduleHold(DateTimeOffset StartsAt, DateTimeOffset EndsAt);
