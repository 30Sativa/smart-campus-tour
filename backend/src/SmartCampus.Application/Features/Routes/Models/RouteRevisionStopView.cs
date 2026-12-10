using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

/// <summary>One stop of a revision. <c>Id</c> is the <c>RouteRevisionStops.Id</c> that a Tour's execution stop ids name.</summary>
public sealed record RouteRevisionStopView(Guid Id, Guid PoiRevisionId, Guid SourcePoiVerificationRecordId,
    int StopOrder, int DwellSeconds, IReadOnlyList<RouteHeadStep> HeadSteps,
    string Name, decimal X, decimal Y, decimal Yaw, string CameraPreset,
    string? NarrationText = null, string? FallbackVideoUrl = null,
    // ADR-0061: the POI the stop's revision belongs to, so a reader can find that POI's newer revisions.
    Guid? PoiProposalId = null,
    // ADR-0060: the POI's approved narration version when it is not the one this stop saved; null when the stop has it.
    int? NewerNarrationRevisionNumber = null);
