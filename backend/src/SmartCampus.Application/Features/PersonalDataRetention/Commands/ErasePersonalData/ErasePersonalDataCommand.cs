using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.PersonalDataRetention.Commands.ErasePersonalData;

/// <summary>Ended Tours past Tours:PersonalDataRetentionDays whose viewer data is not erased yet, at most 50 per run.</summary>
public sealed record ListToursDueForPersonalDataErasureQuery : IQuery<IReadOnlyList<Guid>>;

/// <summary>
/// ADR-0077: erases one Tour's viewer personal data in its own transaction, under the Tour root lock every registration
/// writer takes first. Returns the erased row count; 0 when the Tour is not due or was erased already (idempotent).
/// </summary>
public sealed record ErasePersonalDataCommand(Guid TourId) : ITourMutationCommand<int>;

public sealed class ListToursDueForPersonalDataErasureQueryHandler(IPersonalDataRetentionRepository repository,
    PersonalDataRetentionSettings settings, TimeProvider clock)
    : IRequestHandler<ListToursDueForPersonalDataErasureQuery, IReadOnlyList<Guid>>
{
    public const int BatchSize = 50;

    public Task<IReadOnlyList<Guid>> Handle(ListToursDueForPersonalDataErasureQuery query, CancellationToken ct) =>
        repository.ListToursDueAsync(clock.GetUtcNow().AddDays(-settings.RetentionDays), BatchSize, ct);
}

public sealed class ErasePersonalDataCommandHandler(IPersonalDataRetentionRepository repository, IRegistrationRepository registrations,
    PersonalDataRetentionSettings settings, TimeProvider clock) : IRequestHandler<ErasePersonalDataCommand, int>
{
    public async Task<int> Handle(ErasePersonalDataCommand command, CancellationToken ct)
    {
        var now = clock.GetUtcNow();
        if (await registrations.LockTourAsync(command.TourId, ct) is not { } tour || !IsDue(tour, settings, now)) return 0;
        if (await repository.HasErasureAsync(tour.Id, ct)) return 0;
        var counts = PersonalDataErasure.Apply(await repository.LoadForErasureAsync(tour.Id, ct), now);
        // Counts only: no name, email, row id or code (the AuditLogs.DataJson rule). The row is also the "already erased" mark.
        repository.AddAudit(new AuditLog
        {
            TourId = tour.Id, ActorUserId = null, CorrelationId = Guid.NewGuid(), EntityType = "Tour", EntityId = tour.Id.ToString("D"),
            Action = PersonalDataErasure.AuditAction, ResultCode = "SYSTEM", OccurredAt = now,
            DataJson = JsonSerializer.Serialize(new
            {
                retentionDays = settings.RetentionDays, registrations = counts.Registrations, rows = counts.Rows,
                emailChanges = counts.EmailChanges, invitations = counts.Invitations, sessionsClosed = counts.SessionsClosed
            })
        });
        return counts.Rows;
    }

    /// <summary>Ended (COMPLETED or CANCELLED) at least RetentionDays ago; a cancelled Tour without EndedAt counts from its start.</summary>
    public static bool IsDue(Tour tour, PersonalDataRetentionSettings settings, DateTimeOffset now) =>
        tour.State is "COMPLETED" or "CANCELLED" && (tour.EndedAt ?? tour.ScheduledStartAt) <= now.AddDays(-settings.RetentionDays);
}
