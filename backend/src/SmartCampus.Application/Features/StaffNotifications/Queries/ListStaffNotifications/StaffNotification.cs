using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.StaffNotifications;

/// <summary>
/// One Technical Staff outcome that Staff acts on, read from the append-only audit log. <see cref="Action"/> is the
/// audit action code (the web translates it); <see cref="TargetId"/> is what Staff opens: the POI proposal, the Route,
/// the map version or the robot. <see cref="Subject"/> is that item's name at the time of reading; null when it is gone.
/// <see cref="FailedPoints"/> lists the points a robot route test run failed (ROUTE_TEST_RUN_FAILED); null otherwise.
/// </summary>
public sealed record StaffNotification(long Id, DateTimeOffset OccurredAt, string Action, string? ResultCode,
    Guid? TargetId, string? Subject, int? RevisionNumber, string? RobotCode, string? ActorName,
    IReadOnlyList<StaffNotificationFailedPoint>? FailedPoints = null);

/// <summary>
/// A point the robot reached off target or not at all. <c>Reason</c> is DEVIATED or the robot's Nav2 code;
/// <c>OffsetM</c> is how far off it stopped, when it arrived.
/// </summary>
public sealed record StaffNotificationFailedPoint(string PoiName, string FromPoiName, string Reason, double? OffsetM);
