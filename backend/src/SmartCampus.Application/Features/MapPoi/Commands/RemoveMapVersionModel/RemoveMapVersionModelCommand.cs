using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi.Commands.RemoveMapVersionModel;

/// <summary>ADR-0100 decision 5: removes the active model of a map version; the row stays for audit. Removing none is a no-op.</summary>
public sealed record RemoveMapVersionModelCommand(Guid ActorUserId, Guid MapVersionId) : IPoiMutationCommand<MapVersionModelRemoval>;
