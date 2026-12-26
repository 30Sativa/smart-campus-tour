namespace SmartCampus.Application.Features.Tours.Models;

/// <summary>The running state of a Tour: null fields until Start; <see cref="DwellDeadlineAt"/> is display only (ADR-0043 D12).</summary>
public sealed record TourExecutionView(string State, string? OperationalStatus, string? AssistanceReason, string? CurrentStep,
    Guid? CurrentLegId, string? CurrentLegKind, Guid? CurrentRevisionStopId, Guid? LastArrivedRevisionStopId,
    DateTimeOffset? DwellDeadlineAt, TourCommandView? Command, TourAutoAdvanceView? AutoAdvance = null);
