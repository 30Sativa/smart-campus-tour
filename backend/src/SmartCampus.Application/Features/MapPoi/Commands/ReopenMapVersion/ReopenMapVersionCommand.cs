using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.ReopenMapVersion;

/// <summary>"Mở lại" lifts only the stop; nothing else changes.</summary>
public sealed record ReopenMapVersionCommand(Guid ActorUserId, Guid MapVersionId, ReopenMapVersionRequest Request)
    : IPoiMutationCommand<MapVersionView>;
