namespace SmartCampus.Application.Features.FleetCamera.Models;

/// <summary>
/// The running Tour as the headset MC needs it. quest-stream turns it into the "arrived" and "departed" events the
/// headset app listens to: a new <see cref="VisitId"/> with <see cref="Step"/> OBSERVING and not <see cref="IsHeld"/>
/// is an arrival at <see cref="StopId"/>; NAVIGATING towards <see cref="StopId"/> is a departure.
/// <see cref="NarrationText"/> is the text the Student page reads for that stop. <see cref="NarrationStartsAt"/> is the
/// server time at which the Student page starts reading it (arrival plus the narration lead-in), so the MC's subtitles
/// start at the same moment; <see cref="NarrationAudioUrl"/> is the API path of the same spoken file (ADR-0081), whose
/// length times the subtitles. Both are null when unknown.
/// </summary>
public sealed record QuestTourStop(
    Guid TourId,
    string? Step,
    bool IsHeld,
    Guid? VisitId,
    Guid? StopId,
    int? StopOrder,
    string? StopName,
    string? NarrationText,
    DateTimeOffset? NarrationStartsAt = null,
    string? NarrationAudioUrl = null);
