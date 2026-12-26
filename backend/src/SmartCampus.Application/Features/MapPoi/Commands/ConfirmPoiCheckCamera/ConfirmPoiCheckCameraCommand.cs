using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

namespace SmartCampus.Application.Features.MapPoi.Commands.ConfirmPoiCheckCamera;

public sealed record ConfirmPoiCheckCameraCommand(Guid RunId, Guid ActorUserId, bool Confirmed, string? Note, string? PhotoUrl = null)
    : ITourMutationCommand<PoiCheckRunView>;
