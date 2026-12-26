using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.FleetCommands.Commands.ReportCommandResult;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes.RobotTestRuns;

/// <summary>
/// ADR-0098: every leg the real robot drives is kept as cumulative evidence (<c>dbo.RobotLegEvidence</c>): the legs of a route
/// test run, and every TOUR GoTo that arrives with an arrivedPose. It only records; nothing reads it to block a Tour.
/// The distance is measured against the same 0.7 m threshold as the POI check (<see cref="PoiArrivalEvaluator"/>).
/// </summary>
public sealed class RobotLegEvidenceRecorder(IRouteRobotTestRepository evidence, IRouteRevisionRepository revisions,
    FleetCommandSettings settings)
{
    public static RobotLegEvidence Build(Guid mapVersionId, string fromNode, string toNode, Guid? tourId, Guid? routeRobotTestRunId,
        Guid robotCommandId, DateTimeOffset arrivedAt, double distanceErrorM, bool within) => new()
        {
            Id = Guid.NewGuid(), MapVersionId = mapVersionId, FromNode = fromNode, ToNode = toNode, TourId = tourId,
            RouteRobotTestRunId = routeRobotTestRunId, RobotCommandId = robotCommandId, ArrivedAt = arrivedAt,
            DistanceErrorM = distanceErrorM, Within = within
        };

    /// <summary>
    /// One row for a TOUR GoTo that just arrived: from the stop of the Tour's previous arrival (S before the first) to this
    /// leg's stop, or to S for the end leg. Nothing is written without an arrivedPose on the Tour's map (no distance to count),
    /// or for an end pose an old revision kept apart from S, which has no node.
    /// </summary>
    public async Task RecordTourArrivalAsync(Tour tour, RobotCommand command, CommandArrivedPose? pose, DateTimeOffset now,
        CancellationToken ct)
    {
        if (pose is null || tour.RouteRevisionId is not { } revisionId || command.Kind != RobotCommandKinds.GoTo ||
            command.State != RobotCommandStates.Arrived || command.X is not { } x || command.Y is not { } y || command.Yaw is not { } yaw)
            return;
        if (await revisions.FindRevisionAsync(revisionId, ct) is not { } revision) return;
        var stops = await revisions.GetStopsAsync(revisionId, ct);

        string toNode;
        if (command.LegKind == RobotLegKinds.ToEnd)
        {
            if (revision.EndX != revision.StartX || revision.EndY != revision.StartY) return;
            toNode = RouteLegNodes.Start;
        }
        else if (stops.FirstOrDefault(stop => stop.Id == command.RouteRevisionStopId) is { } stop)
            toNode = RouteLegNodes.Poi(stop.PoiProposalRevisionId);
        else
            return;

        var previousStopId = await evidence.FindLastArrivedTourStopAsync(tour.Id, command.Id, ct);
        var fromNode = previousStopId is { } id && stops.FirstOrDefault(stop => stop.Id == id) is { } previous
            ? RouteLegNodes.Poi(previous.PoiProposalRevisionId)
            : RouteLegNodes.Start;

        var measured = PoiArrivalEvaluator.Evaluate(revision.MapVersionId, (double)x, (double)y, (double)yaw,
            pose.X, pose.Y, pose.YawDeg, pose.FrameId, pose.MapVersionId, settings);
        if (measured.DistanceErrorM is not { } distance) return;
        evidence.Add(Build(revision.MapVersionId, fromNode, toNode, tour.Id, null, command.Id, now, distance, measured.IsWithinTolerance));
    }
}
