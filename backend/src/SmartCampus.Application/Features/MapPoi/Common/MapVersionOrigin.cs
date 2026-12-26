using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>Where a new map version comes from (ADR-0092); UPLOAD has no detail.</summary>
public sealed record MapVersionOrigin(string Source, Guid? SourceMapVersionId = null, Guid? ScannedByRobotId = null,
    DateTimeOffset? ScanStartedAt = null, DateTimeOffset? ScanEndedAt = null)
{
    public static readonly MapVersionOrigin Upload = new(MapVersionSources.Upload);
}
