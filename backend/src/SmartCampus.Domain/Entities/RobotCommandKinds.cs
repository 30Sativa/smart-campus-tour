namespace SmartCampus.Domain.Entities;

/// <summary>Stored and wire values of <see cref="RobotCommand.Kind"/> (ADR-0042 §2).</summary>
public static class RobotCommandKinds
{
    public const string GoTo = "GoTo";
    public const string Cancel = "Cancel";
    public const string LoadMap = "LoadMap";
}
