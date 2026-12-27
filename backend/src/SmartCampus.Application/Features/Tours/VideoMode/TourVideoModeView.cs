namespace SmartCampus.Application.Features.Tours.VideoMode;

/// <summary>
/// ADR-0075: the newest switch of a Tour's video mode. <see cref="Since"/>, <see cref="ActorName"/> and
/// <see cref="Reason"/> are null while the Tour never switched. <see cref="SelectedRevisionStopId"/> is the POI the
/// Operator chose for the fallback video since the newest switch to it; null in LIVE and before a choice (the recording
/// then plays from its beginning).
/// </summary>
public sealed record TourVideoModeView(string Mode, DateTimeOffset? Since, string? ActorName, string? Reason, bool HasFallbackVideo,
    Guid? SelectedRevisionStopId = null);
