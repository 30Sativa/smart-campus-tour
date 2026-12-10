using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ReopenMapVersionCommandHandler(IMapVersionRepository repository, TimeProvider timeProvider)
    : IRequestHandler<ReopenMapVersionCommand, MapVersionView>
{
    public async Task<MapVersionView> Handle(ReopenMapVersionCommand command, CancellationToken cancellationToken)
    {
        await repository.LockMapPreparationStateAsync(command.MapVersionId, cancellationToken);
        var (found, retiredAt) = await repository.LockMapVersionRowAsync(command.MapVersionId, cancellationToken);
        if (!found) throw new NotFoundException("Map version", command.MapVersionId);
        // Reopening an open version changes nothing, so a retry or a second person gets the same result.
        if (retiredAt is null)
            return await MapRetirementView.LoadAsync(repository, command.MapVersionId, cancellationToken);
        if (command.Request.ExpectedRowVersion is { Length: > 0 } expected &&
            !string.Equals(MapRetirement.RowVersionOf(retiredAt), expected, StringComparison.Ordinal))
            throw new ConflictException("Phiên bản bản đồ vừa được người khác thay đổi. Tải lại rồi thử lại.", MapRetirementCodes.Stale);

        await MapRetirement.ApplyReopenAsync(repository, command.MapVersionId, command.ActorUserId, retiredAt,
            timeProvider.GetUtcNow(), cancellationToken);
        return await MapRetirementView.LoadAsync(repository, command.MapVersionId, cancellationToken);
    }
}
