using MediatR;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.MapModels;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.Commands.RemoveMapVersionModel;

public sealed class RemoveMapVersionModelCommandHandler(IMapVersionRepository maps, IMapVersionModelRepository models, TimeProvider clock)
    : IRequestHandler<RemoveMapVersionModelCommand, MapVersionModelRemoval>
{
    public async Task<MapVersionModelRemoval> Handle(RemoveMapVersionModelCommand command, CancellationToken cancellationToken)
    {
        await maps.LockMapPreparationStateAsync(command.MapVersionId, cancellationToken);
        var (found, _) = await maps.LockMapVersionRowAsync(command.MapVersionId, cancellationToken);
        if (!found) throw new NotFoundException("Map version", command.MapVersionId);
        var now = clock.GetUtcNow();
        var removed = await models.MarkActiveRemovedAsync(command.MapVersionId, command.ActorUserId, now, cancellationToken);
        if (removed > 0)
            models.AddAuditLog(new AuditLog
            {
                ActorUserId = command.ActorUserId,
                Action = MapModelCodes.RemovedAudit,
                EntityType = "MapVersion",
                EntityId = command.MapVersionId.ToString("D"),
                ResultCode = "REMOVED",
                OccurredAt = now
            });
        return new MapVersionModelRemoval(command.MapVersionId, removed > 0);
    }
}
