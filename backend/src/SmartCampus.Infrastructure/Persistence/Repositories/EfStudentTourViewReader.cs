using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Assistant;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.Common;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfStudentTourViewReader(ApplicationDbContext context) : IStudentTourViewReader
{
    public async Task<StudentTourViewData?> LoadAsync(Guid tourId, CancellationToken ct)
    {
        var tour = await context.Tours.AsNoTracking()
            .Where(t => t.Id == tourId)
            .Select(t => new
            {
                t.State,
                t.CurrentStep,
                t.OperationalStatus,
                t.IsHeld,
                t.ActiveRouteId,
                t.RouteRevisionId,
                t.CurrentStopVisitId,
                // A versioned Tour (ADR-0043 D9) moves through the RevisionStop columns and lists its stops by
                // PoiProposalRevisionId, so its position must be reported in the same ids.
                CurrentPoiId = t.CurrentRevisionStopId != null ? (Guid?)t.CurrentRevisionStop!.PoiProposalRevisionId
                    : t.CurrentRouteStopId != null ? t.CurrentRouteStop!.PoiId : null,
                LastArrivedPoiId = t.LastArrivedRevisionStopId != null ? (Guid?)t.LastArrivedRevisionStop!.PoiProposalRevisionId
                    : t.LastArrivedRouteStopId != null ? t.LastArrivedRouteStop!.PoiId : null,
                // ADR-0091: the map the stop poses are in, read in the same query.
                MapKey = t.RouteRevisionId != null ? t.RouteRevision!.MapVersion.MapKey : t.ActiveRoute.MapKey,
                // ADR-0099: the scanned image metadata of that map version; a legacy Tour has none.
                Map = t.RouteRevisionId == null ? null : new
                {
                    t.RouteRevision!.MapVersion.ImageWidth,
                    t.RouteRevision!.MapVersion.ImageHeight,
                    t.RouteRevision!.MapVersion.Resolution,
                    t.RouteRevision!.MapVersion.OriginX,
                    t.RouteRevision!.MapVersion.OriginY,
                    t.RouteRevision!.MapVersion.OriginYaw,
                    t.RouteRevision!.MapVersion.Negate,
                    t.RouteRevision!.MapVersion.OccupiedThreshold,
                    t.RouteRevision!.MapVersion.FreeThreshold,
                    t.RouteRevision!.MapVersion.PackageSha256,
                },
                // ADR-0100: the active uploaded 3D model of that map version, if any.
                Model = t.RouteRevisionId == null ? null : t.RouteRevision!.MapVersion.Models
                    .Where(model => model.RemovedAt == null)
                    .Select(model => new { model.ModelUrl, model.Theta, model.Scale, model.X0, model.Y0, model.Z0 })
                    .FirstOrDefault(),
            })
            .SingleOrDefaultAsync(ct);
        if (tour is null) return null;

        var stops = tour.RouteRevisionId is { } revisionId
            ? await context.RouteRevisionStops.AsNoTracking()
                .Where(s => s.RouteRevisionId == revisionId)
                .OrderBy(s => s.StopOrder)
                .Select(s => new StudentTourStopData(s.StopOrder, s.PoiProposalRevisionId, s.Name, null, s.NarrationText,
                    null, null, s.DwellSeconds, s.NarrationRevisionId, new StudentTourPosition(s.X, s.Y, s.Yaw)))
                .ToListAsync(ct)
            : await context.RouteStops.AsNoTracking()
                .Where(s => s.RouteId == tour.ActiveRouteId)
                .OrderBy(s => s.StopOrder)
                .Select(s => new StudentTourStopData(s.StopOrder, s.PoiId, s.Poi.Name, s.Poi.Description, s.Poi.NarrationText,
                    s.Poi.AudioUrl, s.Poi.NarrationSeconds, s.DwellSeconds, null,
                    new StudentTourPosition(s.Poi.X, s.Poi.Y, s.Poi.Yaw)))
                .ToListAsync(ct);
        var video = await TourVideoModeReads.Switches(context, tourId).AsNoTracking().OrderByDescending(e => e.Id)
            .Select(e => new { e.EventType, e.OccurredAt }).FirstOrDefaultAsync(ct);
        var arrivedAt = await TourArrivalReads.ArrivedAtAsync(context, tourId, tour.CurrentStopVisitId, ct);
        return new StudentTourViewData(tour.State, tour.CurrentStep, tour.OperationalStatus, tour.IsHeld,
            tour.CurrentPoiId, tour.LastArrivedPoiId, stops, video?.EventType, video?.OccurredAt, arrivedAt, tour.MapKey,
            tour.Map is { } map
                ? new StudentTourMap(map.ImageWidth, map.ImageHeight, map.Resolution, map.OriginX, map.OriginY, map.OriginYaw,
                    map.Negate, map.OccupiedThreshold, map.FreeThreshold, Convert.ToHexString(map.PackageSha256).ToLowerInvariant())
                : null,
            tour.Model is { } model ? new StudentTourModel(model.ModelUrl, model.Theta, model.Scale, model.X0, model.Y0, model.Z0) : null);
    }

    /// <summary>
    /// The POI the robot stands at, or null while it drives or before the first arrival. A versioned Tour
    /// (ADR-0043 D9) reports the stop it last arrived at with the id used by the Student view
    /// (PoiProposalRevisionId); a legacy Tour reads its RouteStop.
    /// </summary>
    public async Task<AssistantPoi?> FindCurrentPoiAsync(Guid tourId, CancellationToken ct)
    {
        var tour = context.Tours.AsNoTracking()
            .Where(t => t.Id == tourId && t.State == "RUNNING"
                && (t.CurrentStep == "PREPARING_VIEW" || t.CurrentStep == "OBSERVING"));
        if (await tour.AnyAsync(t => t.RouteRevisionId != null, ct))
            return await CurrentRevisionPoiAsync(tour, ct);
        return await tour.Where(t => t.CurrentRouteStopId != null)
            .Select(t => new AssistantPoi(t.CurrentRouteStop!.Poi.Id, t.CurrentRouteStop!.Poi.Name,
                t.CurrentRouteStop!.Poi.Description, t.CurrentRouteStop!.Poi.NarrationText))
            .SingleOrDefaultAsync(ct);
    }

    /// <summary>At a POI the robot stands at the stop it last arrived at; its content comes from the revision snapshot.</summary>
    private static Task<AssistantPoi?> CurrentRevisionPoiAsync(IQueryable<Domain.Entities.Tour> tour, CancellationToken ct) =>
        tour.Where(t => t.LastArrivedRevisionStopId != null)
            .Select(t => new AssistantPoi(t.LastArrivedRevisionStop!.PoiProposalRevisionId, t.LastArrivedRevisionStop!.Name,
                t.LastArrivedRevisionStop!.PoiProposalRevision.Description, t.LastArrivedRevisionStop!.NarrationText))
            .SingleOrDefaultAsync(ct);

    public Task<string?> FindApprovedNarrationTextAsync(Guid narrationRevisionId, CancellationToken ct) =>
        context.PoiNarrationRevisions.AsNoTracking()
            .Where(n => n.Id == narrationRevisionId
                && (n.State == PoiNarrationStates.Approved || n.State == PoiNarrationStates.Superseded))
            .Select(n => (string?)n.NarrationText)
            .SingleOrDefaultAsync(ct);
}
