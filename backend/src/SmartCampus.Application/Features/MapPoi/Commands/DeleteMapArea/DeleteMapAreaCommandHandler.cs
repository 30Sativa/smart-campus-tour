using System.Text.Json;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.DeleteMapArea;

public sealed class DeleteMapAreaCommandHandler(IMapAreaLifecycleRepository areas, IMapVersionRepository maps, TimeProvider timeProvider)
    : IRequestHandler<DeleteMapAreaCommand, MapAreaDeleteResult>
{
    public async Task<MapAreaDeleteResult> Handle(DeleteMapAreaCommand command, CancellationToken cancellationToken)
    {
        // Area lock first (uploads, scans and POI writers), then every version's preparation lock (assignments, deployment
        // checks, route revisions, Tours), lowest id first: nothing new can refer to the area between the count and the delete.
        var area = await areas.LockAreaAsync(command.AreaKey, cancellationToken)
            ?? throw new NotFoundException("Map area", (object)command.AreaKey);
        var versions = (await areas.ListAreaVersionsAsync(command.AreaKey, cancellationToken)).OrderBy(version => version.Id).ToArray();
        foreach (var version in versions)
            await maps.LockMapPreparationStateAsync(version.Id, cancellationToken);

        // Counted in SQL now, not read from a flag: canDelete on the list is only a hint for the button.
        var counts = (await areas.CountReferencesAsync([command.AreaKey], cancellationToken))
            .GetValueOrDefault(command.AreaKey, MapAreaReferenceCounts.None);
        if (!counts.IsEmpty)
        {
            var blockers = MapAreaLifecycleCodes.Blockers(counts);
            throw new ConflictException(
                $"Khu vực {area.DisplayName} đã có dữ liệu nên chỉ ngừng sử dụng được. Đang tham chiếu: {string.Join("; ", blockers.Select(blocker => blocker.Message))}.",
                MapAreaLifecycleCodes.HasData,
                blockers: blockers);
        }

        var deletion = await areas.DeleteAreaAsync(command.AreaKey, cancellationToken);
        areas.AddAuditLog(new AuditLog
        {
            ActorUserId = command.ActorUserId,
            Action = MapAreaLifecycleCodes.DeletedAudit,
            EntityType = "MapArea",
            EntityId = command.AreaKey,
            ResultCode = "DELETED",
            DataJson = JsonSerializer.Serialize(new
            {
                areaKey = command.AreaKey,
                displayName = area.DisplayName,
                deletedVersionCount = deletion.DeletedVersionCount,
                versionNumbers = versions.Select(version => version.VersionNumber).OrderBy(number => number),
                deletedMappingSessionCount = deletion.DeletedMappingSessionCount,
                deletedMappingCommandCount = deletion.DeletedMappingCommandCount
            }),
            OccurredAt = timeProvider.GetUtcNow()
        });
        return new(command.AreaKey, area.DisplayName, deletion.DeletedVersionCount, deletion.DeletedMappingSessionCount);
    }
}
