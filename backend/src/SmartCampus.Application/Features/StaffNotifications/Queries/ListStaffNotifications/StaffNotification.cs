namespace SmartCampus.Application.Features.StaffNotifications.Queries.ListStaffNotifications;

/// <summary>
/// One Technical Staff outcome that Staff acts on, read from the append-only audit log. <see cref="Action"/> is the
/// audit action code (the web translates it); <see cref="TargetId"/> is what Staff opens: the POI proposal, the Route,
/// the map version or the robot. <see cref="Subject"/> is that item's name at the time of reading; null when it is gone.
/// <see cref="FailedPoints"/> lists the points a robot route test run failed (ROUTE_TEST_RUN_FAILED); null otherwise.
/// </summary>
public sealed record StaffNotification(long Id, DateTimeOffset OccurredAt, string Action, string? ResultCode,
    Guid? TargetId, string? Subject, int? RevisionNumber, string? RobotCode, string? ActorName,
    IReadOnlyList<StaffNotificationFailedPoint>? FailedPoints = null);
