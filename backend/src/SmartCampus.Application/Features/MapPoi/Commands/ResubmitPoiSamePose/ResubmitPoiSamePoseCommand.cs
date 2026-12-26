using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.MapPoi.Models;

namespace SmartCampus.Application.Features.MapPoi.Commands.ResubmitPoiSamePose;

/// <summary>
/// "Gửi kiểm lại cùng vị trí": after a FAIL caused by the robot, Staff send the same pose for a new check. One result per
/// revision stays the rule, so the current revision is copied unchanged into a new revision (same navigation fingerprint)
/// and that new revision is submitted, in the one transaction of <see cref="IPoiMutationCommand{TResponse}"/>.
/// </summary>
public sealed record ResubmitPoiSamePoseCommand(Guid ActorUserId, Guid ProposalId, SubmitPoiProposalRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
