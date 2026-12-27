namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>
/// A point the run reached off target or not at all, the run went on (18/12/2026 rule, ADR-0098). <c>Reason</c> is the leg's
/// <c>FailureCode</c>: DEVIATED or the robot's Nav2 code. <c>ProposalId</c> links the POI when the list endpoint knows it.
/// </summary>
public sealed record RouteRobotTestFailedStopView(
    int LegIndex,
    Guid? PoiRevisionId,
    Guid? ProposalId,
    string PoiName,
    string FromPoiName,
    string Reason,
    double? OffsetM);
