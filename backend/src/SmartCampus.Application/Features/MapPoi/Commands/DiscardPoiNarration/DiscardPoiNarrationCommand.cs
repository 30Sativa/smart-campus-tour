using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiNarration;

/// <summary>
/// Drops a narration draft without approving it (ADR-0060). The row stays as history. A POI always keeps a narration
/// (ADR-0079): the draft of a POI with no approved version is its only narration and is edited, not discarded.
/// </summary>
public sealed record DiscardPoiNarrationCommand(Guid ActorUserId, Guid ProposalId, int RevisionNumber, ChangePoiNarrationRequest Request)
    : IPoiMutationCommand<PoiNarrationRevisionView>;
