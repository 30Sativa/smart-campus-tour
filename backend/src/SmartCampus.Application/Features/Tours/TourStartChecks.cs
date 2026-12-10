using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.MapPoi;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours;

/// <summary>
/// <see cref="CanStart"/> is true only when every returned check passed. <see cref="OpensAt"/> is the first instant Start
/// is accepted (ScheduledStartAt − StartEarlyLimit, ADR-0050; creation for a quick Tour, ADR-0053); null on movement
/// checks during a Tour.
/// </summary>
public sealed record TourStartChecks(IReadOnlyList<ConflictCheck> Checks, bool CanStart, IReadOnlyList<string> BlockedBy)
{
    public DateTimeOffset? OpensAt { get; init; }
}
