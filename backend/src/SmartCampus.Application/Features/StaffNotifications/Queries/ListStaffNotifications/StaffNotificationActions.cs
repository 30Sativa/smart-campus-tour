using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;

namespace SmartCampus.Application.Features.StaffNotifications;

/// <summary>
/// The audit actions that are Staff's news: Technical Staff decided on something Staff prepared or depends on.
/// Raw <c>DataJson</c> is never read. Adding an action here is a public contract change (docs/architecture.md).
/// </summary>
public static class StaffNotificationActions
{
    public const string PoiVerified = "POI_TECHNICAL_VERIFIED";
    public const string PoiRejected = "POI_TECHNICAL_REJECTED";
    public const string PoiPoseCaptureVerified = "POI_POSE_CAPTURE_VERIFIED";
    public const string RouteTestPassed = "ROUTE_TEST_PASSED";
    public const string RouteTestFailed = "ROUTE_TEST_FAILED";
    public const string MapDeploymentChecked = "MAP_DEPLOYMENT_CHECK_RECORDED";
    public const string RobotInspectionReleased = "ROBOT_INSPECTION_RELEASED";

    /// <summary>
    /// A robot route test run that ended Failed. Only the runs that reached the end with failed points
    /// (<see cref="RobotRunLegsFailed"/>) are Staff's news; a run stopped by a heavy error is Technical's.
    /// </summary>
    public const string RouteRobotTestFailed = "ROUTE_TEST_RUN_FAILED";
    public const string RobotRunLegsFailed = Routes.RouteRobotTestProgress.LegsFailedCode;

    public static readonly IReadOnlyList<string> All =
        [PoiVerified, PoiRejected, PoiPoseCaptureVerified, RouteTestPassed, RouteTestFailed, MapDeploymentChecked, RobotInspectionReleased,
         RouteRobotTestFailed];
}
