using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.MapModels;

namespace SmartCampus.Application.Features.MapPoi.Commands.SaveMapVersionModel;

/// <summary>
/// ADR-0100 decision 5: attaches a model and its fit to a map version that is not retired, replacing the active one in
/// the same transaction. Idempotent on (actor, RequestId).
/// </summary>
public sealed record SaveMapVersionModelCommand(Guid ActorUserId, Guid MapVersionId, SaveMapVersionModelRequest Request)
    : IPoiMutationCommand<MapVersionModelView>;
