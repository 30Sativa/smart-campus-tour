using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.ApprovePoiNarration;

/// <summary>
/// Approves a narration draft (ADR-0060). The approver must not be the draft's last editor; the previously approved
/// version becomes SUPERSEDED in the same transaction. There is no automatic or self approval.
/// </summary>
public sealed record ApprovePoiNarrationCommand(Guid ActorUserId, Guid ProposalId, int RevisionNumber, ChangePoiNarrationRequest Request)
    : IPoiMutationCommand<PoiNarrationRevisionView>;
