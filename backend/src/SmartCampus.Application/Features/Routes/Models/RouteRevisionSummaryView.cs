using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteRevisionSummaryView(Guid RevisionId, int RevisionNumber, Guid MapVersionId,
    string MapPackageSha256, string ConfigurationFingerprint, bool IsSubmitted, string VerificationStatus,
    Guid? EffectiveTestRunId, DateTimeOffset CreatedAt,
    // ADR-0065: VerificationStatus may then be LEGS_INCOMPLETE; LegCoverage is null on a fixed route.
    bool ViewerChoosesNextStop = false, RouteLegCoverageView? LegCoverage = null);
