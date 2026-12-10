namespace SmartCampus.Domain.Entities;

/// <summary>Stored values of <see cref="RobotCommand.Purpose"/> (ADR-0090).</summary>
public static class RobotCommandPurposes
{
    public const string Tour = "TOUR";
    public const string LoadMap = "LOAD_MAP";
    public const string PoiCheck = "POI_CHECK";
    public const string RouteTest = "ROUTE_TEST";
    public const string Mapping = "MAPPING";
    public const string Nav = "NAV";
}
