using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.SavePoiNarrationDraft;

/// <summary>
/// Creates the narration draft of a POI or edits it in place (ADR-0060). Narration does not depend on the POI's
/// technical result: any POI that exists and is not discarded can have one.
/// </summary>
public sealed record SavePoiNarrationDraftCommand(Guid ActorUserId, Guid ProposalId, SavePoiNarrationDraftRequest Request)
    : IPoiMutationCommand<PoiNarrationRevisionView>;
