namespace SmartCampus.Application.Features.Tours.Narration;

/// <summary>
/// ADR-0067: whether a Tour still to run can take the newest approved narration of its POIs. <see cref="BlockedCode"/>
/// is null when it can; otherwise one of <see cref="TourNarrationRefresh"/>'s codes, with a sentence for Staff.
/// </summary>
public sealed record TourNarrationStatus(Guid TourId, Guid? RouteRevisionId, int? RouteRevisionNumber, bool CanRefresh,
    string? BlockedCode, string? BlockedReason, IReadOnlyList<TourNarrationStopView> Stops);
