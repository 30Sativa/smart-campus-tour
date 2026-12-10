using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// Creates the narration draft of a POI or edits it in place (ADR-0060). Narration does not depend on the POI's
/// technical result: any POI that exists and is not discarded can have one.
/// </summary>
public sealed record SavePoiNarrationDraftCommand(Guid ActorUserId, Guid ProposalId, SavePoiNarrationDraftRequest Request)
    : IPoiMutationCommand<PoiNarrationRevisionView>;
