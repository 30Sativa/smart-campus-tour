using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ListPoiRevisionCheckRunsQuery(Guid PoiRevisionId) : IRequest<PoiRevisionCheckRunsView>;

public sealed class ListPoiRevisionCheckRunsQueryHandler(
    IPoiCheckRunRepository poiCheckRuns,
    IMappingSessionRepository? mappingSessions = null)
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

        var robots = (await poiCheckRuns.ListPhysicalRobotsWithNavStateAsync(ct))
            .Where(r => !r.IsDeactivated &&
                        r.AssignedMapVersionId == revision.MapVersionId &&
                        r.RobotMapLoad?.LoadedMapVersionId == revision.MapVersionId)
            .ToArray();

        if (robots.Length == 0)
        {
            return (false, "NO_READY_ROBOT",
                $"Không có robot nào đã nạp bản đồ {mapAreaName} v{mapVersionNumber}.", null);
        }

        var openPoiCheckRobots = await poiCheckRuns.ListOpenPoiCheckRunRobotIdsAsync(ct);
        var openPrimaryRobots = mappingSessions is null
            ? new HashSet<Guid>()
            : (await mappingSessions.ListOpenPrimaryCommandsAsync(ct)).Select(c => c.RobotId).ToHashSet();

        var navOnRobots = robots.Where(r => r.NavActive).ToArray();
        if (navOnRobots.Length == 0)
        {
            return (false, "NAV_OFF",
                $"Robot trên bản đồ {mapAreaName} v{mapVersionNumber} chưa bật Nav2.", null);
        }

        foreach (var candidate in navOnRobots)
        {
            var busy = candidate.CurrentTourId is not null ||
                       openPoiCheckRobots.Contains(candidate.Id) ||
                       openPrimaryRobots.Contains(candidate.Id) ||
                       await poiCheckRuns.HasActiveMappingSessionAsync(candidate.Id, ct);
            if (!busy)
                return (true, null, null, candidate);
        }

        return (false, "ROBOT_BUSY",
            $"Robot trên bản đồ {mapAreaName} v{mapVersionNumber} đang bận thực hiện lệnh khác.", null);
    }
}
