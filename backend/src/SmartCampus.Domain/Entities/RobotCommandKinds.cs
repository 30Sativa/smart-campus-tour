namespace SmartCampus.Domain.Entities;

/// <summary>Stored and wire values of <see cref="RobotCommand.Kind"/> (ADR-0042 §2, ADR-0090, ADR-0092).</summary>
public static class RobotCommandKinds
{
    public const string GoTo = "GoTo";
    public const string Cancel = "Cancel";
    public const string LoadMap = "LoadMap";
    /// <summary>ADR-0092: start "robot map" for a mapping session.</summary>
    public const string StartMapping = "StartMapping";
    /// <summary>ADR-0092: save, package and upload the scan, then stop "robot map"; with discard, only stop.</summary>
    public const string StopMapping = "StopMapping";
    public const string StartNav = "StartNav";
    public const string StopNav = "StopNav";
    /// <summary>Sets AMCL initial pose (/initialpose) from the web UI inside Deployment Check.</summary>
    public const string SetInitialPose = "SetInitialPose";

    public static bool IsMapping(string kind) => kind is StartMapping or StopMapping;

    public static bool IsNav(string kind) => kind is StartNav or StopNav;

    public static bool IsInitialPose(string kind) => kind == SetInitialPose;

    public static bool IsNavGroup(string kind) => IsNav(kind) || IsInitialPose(kind);

    /// <summary>Configuration commands (not Tour legs): delivered without a current telemetry stream, never UNKNOWN.</summary>
    public static bool IsRobotConfiguration(string kind) => kind is LoadMap or StartMapping or StopMapping or StartNav or StopNav or SetInitialPose;
}
