using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.CreatePoiRevision;

public sealed record CreatePoiRevisionCommand(Guid ActorUserId, Guid ProposalId, CreatePoiRevisionRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
