using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;

/// <summary>
/// "Ngưng dùng" for a POI that once passed and that a route revision uses, so it cannot be discarded (ADR-0062).
/// Saved routes and Tours keep their stops; the POI takes no new revision, submission, result, narration change or
/// import, leaves the verification queue, and SaveRouteRevision refuses it until it is reactivated.
/// </summary>
public sealed record RetirePoiProposalCommand(Guid ActorUserId, Guid ProposalId, ChangePoiProposalLifecycleRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
