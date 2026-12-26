using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Queries.ListPoiRevisionCheckRuns;

public sealed class ListPoiRevisionCheckRunsQueryHandler(
    IPoiCheckRunRepository poiCheckRuns,
    FleetCommandSettings? settings = null,
    TimeProvider? clock = null,
    ITourManagementRepository? tours = null,
    IRouteRobotTestRepository? routeTests = null,
    IFleetTelemetryStore? telemetry = null)
    : IRequestHandler<ListPoiRevisionCheckRunsQuery, PoiRevisionCheckRunsView>
{
    public async Task<PoiRevisionCheckRunsView> Handle(ListPoiRevisionCheckRunsQuery query, CancellationToken ct)
    {
        var revision = await poiCheckRuns.FindPoiRevisionWithDetailsAsync(query.PoiRevisionId, ct)
            ?? throw new NotFoundException("POI proposal revision", query.PoiRevisionId);

        var runs = await poiCheckRuns.ListByPoiRevisionAsync(query.PoiRevisionId, ct);
        var mapAreaName = revision.MapVersion.AreaKeyNavigation.DisplayName;
        var mapVersionNumber = revision.MapVersion.VersionNumber;

        var (canStart, blockerCode, blockerMessage, readyRobot) =
            await EvaluateReadinessAsync(revision, mapAreaName, mapVersionNumber, ct);

        return new PoiRevisionCheckRunsView(
            revision.Id,
            canStart,
            blockerCode,
            blockerMessage,
            mapAreaName,
            mapVersionNumber,
            readyRobot?.Id,
            readyRobot?.RobotCode,
            readyRobot?.DisplayName,
            runs.Select(r => PoiCheckRunMapper.ToView(r)).ToArray());
    }

    private async Task<(bool CanStart, string? BlockerCode, string? BlockerMessage, Robot? ReadyRobot)> EvaluateReadinessAsync(
        PoiProposalRevision revision, string mapAreaName, int mapVersionNumber, CancellationToken ct)
    {
        if (revision.PoiProposalSubmission is null ||
            revision.Proposal.DiscardedAt is not null ||
            revision.Proposal.RetiredAt is not null ||
            revision.Proposal.CurrentRevision != revision.RevisionNumber ||
            revision.PoiVerificationRecord is not null)
        {
            return (false, "POI_NOT_PENDING", "Phiên bản POI này không còn ở trạng thái chờ kiểm chứng.", null);
        }

        // The same robot conditions and messages as start, without locks (shared with the route test run, ADR-0098).
        var fleet = settings ?? new FleetCommandSettings();
        var choice = await RobotRunEligibility.ChooseAsync(new RobotRunSources(poiCheckRuns, tours, routeTests, telemetry),
            robot => robot.AssignedMapVersionId == revision.MapVersionId && robot.RobotMapLoad?.LoadedMapVersionId == revision.MapVersionId,
            mapAreaName, mapVersionNumber, (clock ?? TimeProvider.System).GetUtcNow(), fleet.AcceptWindow + fleet.LegResultTimeout,
            lockChosen: false, ct);
        if (choice.Robot is { } ready)
            return (true, null, null, ready);
        return (false, choice.Blocker?.Code, choice.Blocker?.Message, null);
    }
}
