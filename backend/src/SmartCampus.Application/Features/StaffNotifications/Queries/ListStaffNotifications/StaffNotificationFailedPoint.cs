namespace SmartCampus.Application.Features.StaffNotifications.Queries.ListStaffNotifications;

/// <summary>
/// A point the robot reached off target or not at all. <c>Reason</c> is DEVIATED or the robot's Nav2 code;
/// <c>OffsetM</c> is how far off it stopped, when it arrived.
/// </summary>
public sealed record StaffNotificationFailedPoint(string PoiName, string FromPoiName, string Reason, double? OffsetM);
