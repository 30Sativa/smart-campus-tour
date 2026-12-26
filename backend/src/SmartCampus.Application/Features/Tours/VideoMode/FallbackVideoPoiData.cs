using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.VideoMode;

/// <summary>
/// ADR-0075 stage 2 (update 2026-12-04): the POI the Operator chose for the fallback video, stored as a
/// <see cref="TourLifecycleEvents.FallbackVideoPoiSelected"/> event; the relay plays from that POI's mark.
/// </summary>
public sealed record FallbackVideoPoiData(Guid RevisionStopId);
