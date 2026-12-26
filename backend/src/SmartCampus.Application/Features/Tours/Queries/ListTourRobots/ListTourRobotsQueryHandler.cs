using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Application.Features.Tours.Cancellation;
using SmartCampus.Application.Features.Tours.Preparation;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Queries.ListTourRobots;

public sealed class ListTourRobotsQueryHandler(IRouteRevisionRepository revisions, IPhysicalRobotRepository robots,
    IMapVersionRepository maps, ITourManagementRepository tours, TourScheduleSettings settings, FleetCommandSettings fleet,
    TimeProvider clock)
    : IRequestHandler<ListTourRobotsQuery, IReadOnlyList<TourRobotOption>>
{
    public async Task<IReadOnlyList<TourRobotOption>> Handle(ListTourRobotsQuery query, CancellationToken ct)
    {
        var revision = await revisions.FindRevisionAsync(query.RouteRevisionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên bản tuyến.");
        var map = await revisions.GetMapAsync(revision.MapVersionId, ct)
            ?? throw new NotFoundException("Không tìm thấy phiên bản bản đồ.");
        var latest = (await robots.ListLatestDeploymentChecksAsync(ct)).ToDictionary(check => check.RobotId);
        var hold = query.Quick ? await QuickHoldAsync(revision.Id, ct) : null;
        var result = new List<TourRobotOption>();
        foreach (var robot in (await robots.ListPhysicalRobotsAsync(ct)).Where(robot => !robot.IsDeactivated))
        {
            var block = TourTarget.RobotBlockReason(robot, latest.GetValueOrDefault(robot.Id), map, revision);
            var clash = hold is { } window
                ? (await tours.GetActiveReservationsAsync(robot.Id, window.HoldStartsAt, window.HoldEndsAt, ct)).FirstOrDefault()
                : null;
            result.Add(new TourRobotOption(robot.RobotCode, robot.DisplayName, block is null, block, robot.NeedsInspection,
                clash?.TourName, clash?.EndsAt, hold));
        }
        return result;
    }

    /// <summary>
    /// The hold a quick Tour created now would take (CreateTourCommandHandler), or null when the route cannot size one;
    /// create then refuses with its own reason.
    /// </summary>
    private async Task<QuickTourPreview?> QuickHoldAsync(Guid revisionId, CancellationToken ct)
    {
        RouteRevision revision;
        try { (revision, _) = await TourTarget.RequireTestedRevisionAsync(revisions, maps, revisionId, lockTarget: false, ct); }
        catch (ConflictException) { return null; }
        var plan = await TourTarget.PlanReservationAsync(revisions, revision, settings, ct);
        var now = clock.GetUtcNow();
        var startBy = TourSchedule.QuickTourDeadline(now, settings.ShortNoticeMinLead);
        var (startsAt, endsAt) = TourSchedule.QuickTourHold(now, startBy, plan.ExpectedDurationSeconds);
        return new(plan.ExpectedDurationSeconds, startBy, startsAt, endsAt, TourAutoCancel.HoldEndsAt(startBy, endsAt, fleet.StartLateLimit));
    }
}
