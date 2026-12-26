using SmartCampus.Application.Features.Tours.VideoMode;

namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>
/// A Tour on a shift names its <see cref="ScheduledStartAt"/>. A quick Tour (ADR-0053) names a
/// <see cref="ShortNoticeReason"/> and no start: the server sets its latest Start.
/// </summary>
public sealed record CreateTourInput(string Name, string? Description, Guid RouteRevisionId, string RobotCode,
    Guid OperatorUserId, DateTimeOffset? ScheduledStartAt, string? FallbackVideoUrl, int Capacity, string? ShortNoticeReason = null,
    IReadOnlyList<FallbackVideoMark>? FallbackVideoMarks = null);
