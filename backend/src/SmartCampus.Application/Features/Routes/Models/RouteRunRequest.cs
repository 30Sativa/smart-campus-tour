using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteRunRequest(
    Guid RequestId, string RobotCode, Guid ParticipatingStaffUserId,
    string ResultCode, bool AllStopsReached, bool SafelyStopped, bool LocalizationPassed,
    string? FailureReason, string EvidenceNote,
    // ADR-0065: the revision stop ids in the order driven; required on a voting route, ignored on a fixed one.
    IReadOnlyList<Guid>? TraversedStopIds = null,
    // ADR-0078: 0-5 photos this checker uploaded with POST api/technical/evidence-photo-upload.
    IReadOnlyList<string>? EvidencePhotoUrls = null);
