namespace SmartCampus.Application.Features.Tours.Narration;

/// <summary>One stop of a Tour and the narration it would say: the Tour's snapshot and the POI's newest approved text.</summary>
public sealed record TourNarrationStopView(Guid StopId, int StopOrder, string Name, string? CurrentText,
    string? ApprovedText, int? ApprovedRevisionNumber, bool HasNewer);
