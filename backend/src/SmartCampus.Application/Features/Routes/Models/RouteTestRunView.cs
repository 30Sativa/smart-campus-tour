using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

/// <summary>
/// One recorded run. Since nobody types a duration, <c>MeasuredDurationSeconds</c> holds the estimate stored when it was
/// recorded (older runs keep what was typed); screens no longer show it. It and <c>MeasurementBasis</c> go with the columns
/// in a later schema version.
/// </summary>
public sealed record RouteTestRunView(Guid Id, Guid RouteRevisionId, Guid MapVersionId, string MapPackageSha256,
    string RobotCode, Guid CheckedByUserId, Guid ParticipatingStaffUserId, string ResultCode,
    bool AllStopsReached, bool SafelyStopped, bool LocalizationPassed, int MeasuredDurationSeconds,
    string? FailureReason, string EvidenceNote, DateTimeOffset CheckedAt, string? MeasurementBasis,
    // Names for the Staff fail banner; null for a deleted account or a view built before the names were read.
    string? CheckedByName = null, string? ParticipatingStaffName = null,
    // ADR-0065: the revision stop ids in the order driven, recorded on a voting route; null on a fixed one.
    IReadOnlyList<Guid>? TraversedStopIds = null,
    // The same steps named from the run's own revision, so a run carried from another revision still reads by POI name.
    IReadOnlyList<RouteTestRunStopView>? TraversedStops = null,
    // ADR-0078: the evidence photos' Cloudinary URLs; empty when the run has none.
    IReadOnlyList<string>? EvidencePhotoUrls = null);
