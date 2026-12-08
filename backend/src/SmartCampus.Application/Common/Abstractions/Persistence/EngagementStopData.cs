namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>A stop of the Tour's route revision; <see cref="PoiId"/> is the POI proposal, stable across revisions.</summary>
public sealed record EngagementStopData(Guid StopId, Guid PoiId, string Name, int StopOrder, int PlannedDwellSeconds);
