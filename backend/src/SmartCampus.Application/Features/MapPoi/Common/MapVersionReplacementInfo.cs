namespace SmartCampus.Application.Features.MapPoi.Common;

/// <summary>Metadata returned when Rule A1 replaces an unchecked version and reassigns its robot.</summary>
public sealed record MapVersionReplacementInfo(int ReplacedVersionNumber, Guid RobotId, string RobotCode);
