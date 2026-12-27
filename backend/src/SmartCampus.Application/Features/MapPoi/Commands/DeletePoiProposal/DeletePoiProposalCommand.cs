using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.DeletePoiProposal;

/// <summary>
/// ADR-0102: deletes a POI for good while no route revision stops at any of its revisions (retired routes included), with
/// its revisions, submissions, verification records, robot check runs, import receipts and narration revisions. Otherwise
/// 409 POI_IN_ROUTE naming the routes: the POI can only be retired. Discarded and retired POIs are deleted the same way.
/// </summary>
public sealed record DeletePoiProposalCommand(Guid ActorUserId, Guid ProposalId)
    : IPoiMutationCommand<DeletePoiProposalResult>, IPoiQueueCommand;
