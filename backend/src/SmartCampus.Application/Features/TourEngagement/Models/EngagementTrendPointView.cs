namespace SmartCampus.Application.Features.TourEngagement.Models;

/// <summary>One chronological point in Period Analytics trend charts, built strictly from persisted ended Tours.</summary>
public sealed record EngagementTrendPointView(DateTimeOffset BucketStart, string Label, int TourCount, int CompletedCount,
    int EndedEarlyCount, int AcceptedRows, int JoinedRows, double? JoinRate, int Questions, double? QuestionsPerTour,
    int ViewersLeft);
