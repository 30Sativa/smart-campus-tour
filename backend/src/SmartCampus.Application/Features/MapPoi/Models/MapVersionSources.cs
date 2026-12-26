namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>Stored values of MapVersions.Source (ADR-0092).</summary>
public static class MapVersionSources
{
    public const string Upload = "UPLOAD";
    public const string RobotScan = "ROBOT_SCAN";
    public const string Edited = "EDITED";

    public static bool AcceptsEditedPackage(string source) => source is RobotScan or Edited;
}
