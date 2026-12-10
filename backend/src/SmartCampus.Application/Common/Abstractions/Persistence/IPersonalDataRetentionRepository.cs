using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Common.Abstractions.Persistence;

/// <summary>ADR-0077 (FR-40d / NS-07): finds ended Tours past the retention period and loads their viewer rows for erasure.</summary>
public interface IPersonalDataRetentionRepository
{
    /// <summary>
    /// COMPLETED or CANCELLED Tours with at least one registration, ended (EndedAt, or ScheduledStartAt for a cancelled
    /// Tour that has none) at or before <paramref name="endedAtOrBefore"/>, with no erasure audit yet; oldest first.
    /// </summary>
    Task<IReadOnlyList<Guid>> ListToursDueAsync(DateTimeOffset endedAtOrBefore, int limit, CancellationToken ct);

    Task<bool> HasErasureAsync(Guid tourId, CancellationToken ct);

    /// <summary>Tracked registrations of the Tour with every roster row, its email-change requests, invitation and sessions.</summary>
    Task<IReadOnlyList<GroupRegistration>> LoadForErasureAsync(Guid tourId, CancellationToken ct);

    void AddAudit(AuditLog audit);
}
