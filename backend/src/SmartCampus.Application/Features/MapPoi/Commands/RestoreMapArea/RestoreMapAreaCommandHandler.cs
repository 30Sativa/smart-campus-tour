using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class RestoreMapAreaCommandHandler(IMapAreaLifecycleRepository areas, IMapVersionRepository maps, TimeProvider timeProvider)
    : IRequestHandler<RestoreMapAreaCommand, MapAreaRestoreResult>
{
    public async Task<MapAreaRestoreResult> Handle(RestoreMapAreaCommand command, CancellationToken cancellationToken)
    {
        var area = await areas.LockAreaAsync(command.AreaKey, cancellationToken)
            ?? throw new NotFoundException("Map area", (object)command.AreaKey);
        var newest = (await areas.ListAreaVersionsAsync(command.AreaKey, cancellationToken))
            .Where(version => version.RetiredAt is not null).MaxBy(version => version.VersionNumber);
        if (newest is null) return new(command.AreaKey, area.DisplayName, null);

        // The same two locks the single-version reopen takes.
        await maps.LockMapPreparationStateAsync(newest.Id, cancellationToken);
        var (found, retiredAt) = await maps.LockMapVersionRowAsync(newest.Id, cancellationToken);
        if (!found) throw new NotFoundException("Map version", newest.Id);
        if (retiredAt is not null)
        {
            var now = timeProvider.GetUtcNow();
            await MapRetirement.ApplyReopenAsync(maps, newest.Id, command.ActorUserId, retiredAt, now, cancellationToken);
            areas.AddAuditLog(new AuditLog
            {
                ActorUserId = command.ActorUserId,
                Action = MapAreaLifecycleCodes.RestoredAudit,
                EntityType = "MapArea",
                EntityId = command.AreaKey,
                ResultCode = "RESTORED",
                DataJson = JsonSerializer.Serialize(new { displayName = area.DisplayName, mapVersionId = newest.Id, newest.VersionNumber }),
                OccurredAt = now
            });
        }
        return new(command.AreaKey, area.DisplayName, await MapRetirementView.LoadAsync(maps, newest.Id, cancellationToken));
    }
}
