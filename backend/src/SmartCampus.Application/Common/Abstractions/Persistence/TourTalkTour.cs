namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>The Tour facts the Staff side of Tour talk checks (ADR-0070), read without locks.</summary>
public sealed record TourTalkTour(Guid TourId, string State, DateTimeOffset ScheduledStartAt, Guid? OperatorUserId, string? OperatorName);
