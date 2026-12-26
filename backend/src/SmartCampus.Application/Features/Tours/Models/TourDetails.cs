using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Tours.Execution;
using SmartCampus.Application.Features.Tours.Narration;
using SmartCampus.Application.Features.Tours.VideoMode;
using SmartCampus.Application.Features.Tours.Voting;

namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>A Tour scheduled from a revision has null Route/ActiveRoute and carries RouteRevision instead.</summary>
public sealed record TourDetails(TourSummary Tour, RouteDetails? Route, RouteDetails? ActiveRoute,
    string? FallbackVideoUrl, DateTimeOffset? StartedAt, DateTimeOffset? EndedAt, string? EndReason,
    TourUsage Usage, TourPermissions Permissions, RouteRevisionView? RouteRevision,
    RouteTestParticipantView? Operator, TourReservationView? Reservation,
    TourExecutionView? Execution = null, TourAllowedActions? AllowedActions = null,
    TourBallotView? Ballot = null, Guid? LeadingStopId = null, TourNextTargetView? NextTarget = null,
    IReadOnlyList<TourStopProgressView>? StopProgress = null,
    // ADR-0065 rule 8: on a voting route whose current leg has stopped, where Retry/Resume would go; null otherwise.
    TourNextTargetView? RetryTarget = null,
    // ADR-0065 addendum: while a ballot shows, how many Viewers are accepted and in the room, for the vote turnout.
    TourViewerPresence? Viewers = null, DateTimeOffset? OperatorLastSeenAt = null,
    DateTimeOffset? OperatorDisconnectedSince = null, int OperatorDisconnectEndEarlyMinutes = 5,
    TourEndedEarlyView? EndedEarlyByBackupStaff = null,
    // ADR-0075: what Viewers of a RUNNING Tour watch and the newest switch; null outside RUNNING.
    TourVideoModeView? Video = null,
    // ADR-0075 stage 2: where each POI starts in the current fallback video, in recording order; empty without marks.
    IReadOnlyList<FallbackVideoMark>? FallbackVideoMarks = null,
    // Who marked the Tour READY (the latest READY not followed by a reopen) and who last reopened it, if anyone.
    ActorStamp? ReadyBy = null, ActorStamp? LastReopenedBy = null,
    // ADR-0080 amendment: the narration Viewers hear at the current stop, for the Operator's recorder; null otherwise.
    TourNarrationNowView? Narration = null);
