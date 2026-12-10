namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>
/// Where the robot's POIs come from: the stops of its RUNNING Tour (presets frozen in the route revision), otherwise the
/// latest PASS revision of every POI on the map assigned to the robot, otherwise nothing.
/// </summary>
public sealed record RobotHeadPoiSet(string Source, Guid? TourId, Guid? MapVersionId, IReadOnlyList<RobotHeadPoiView> Pois);
