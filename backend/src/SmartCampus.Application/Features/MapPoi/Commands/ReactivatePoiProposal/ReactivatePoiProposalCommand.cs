using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.ReactivatePoiProposal;

/// <summary>"Dùng lại" lifts only the retirement; nothing else changes.</summary>
public sealed record ReactivatePoiProposalCommand(Guid ActorUserId, Guid ProposalId, ChangePoiProposalLifecycleRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
