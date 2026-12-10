using SmartCampus.Application.Common.Models;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// Read-only situation of a Tour for list rows. <see cref="CommandState"/> is the current leg's GoTo, the command
/// <c>GetTour</c> shows. <see cref="NeedsReconcile"/> is true while any GoTo of the Tour is UNKNOWN, in any Tour state.
/// </summary>
public sealed record TourExecutionSummary(string? OperationalStatus, string? AssistanceReason, string? CurrentStep,
    string? CommandState, bool NeedsReconcile);
