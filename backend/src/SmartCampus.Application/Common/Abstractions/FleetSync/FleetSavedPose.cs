namespace SmartCampus.Application.Common.Abstractions.FleetSync;

/// <summary>
/// ADR-0100 (17/12/2026 update): the last map pose the robot saved while navigation ran, reported so the web can offer
/// "Dùng lại" after a restart. Only offered back: nothing publishes it unless a Technical Staff presses that button.
/// </summary>
public sealed record FleetSavedPose(double X, double Y, double YawDeg, Guid MapVersionId, DateTimeOffset SavedAt);
