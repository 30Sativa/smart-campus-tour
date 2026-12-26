using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Tours.Execution;

/// <summary>
/// <see cref="CanStart"/> is true only when every returned check passed. <see cref="OpensAt"/> is the first instant Start
/// is accepted (ScheduledStartAt − StartEarlyLimit, ADR-0050; creation for a quick Tour, ADR-0053); null on movement
/// checks during a Tour.
/// </summary>
public sealed record TourStartChecks(IReadOnlyList<ConflictCheck> Checks, bool CanStart, IReadOnlyList<string> BlockedBy)
{
    public DateTimeOffset? OpensAt { get; init; }
}
