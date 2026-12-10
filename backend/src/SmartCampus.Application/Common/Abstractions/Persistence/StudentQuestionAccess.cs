using SmartCampus.Domain.Entities;
namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary><see cref="ScheduledStartAt"/> decides when the waiting room may already ask (StudentQuestionWindow).</summary>
public sealed record StudentQuestionAccess(Guid SessionId, string TourState, string RowType, DateTimeOffset? ScheduledStartAt = null);
