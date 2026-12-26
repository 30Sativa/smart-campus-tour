using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.StudentTour.Queries.GetStudentTourView;

/// <summary>
/// <see cref="StopId"/>, <see cref="Progress"/> (VISITED, SKIPPED, CURRENT, NEXT, REMAINING) and <see cref="LockReason"/> are
/// set only on a route where Viewers choose the next stop (ADR-0065); <see cref="StopId"/> is what a vote names.
/// <see cref="Position"/> (ADR-0091) is the stop's pose in the map frame of <see cref="StudentTourView.MapKey"/>; null when
/// unknown.
/// </summary>
public sealed record StudentTourStop(int Order, Guid PoiId, string Name, string? Description, string? NarrationText,
    string? AudioUrl, int? NarrationSeconds, int DwellSeconds, Guid? StopId = null, string? Progress = null, string? LockReason = null,
    StudentTourPosition? Position = null);
