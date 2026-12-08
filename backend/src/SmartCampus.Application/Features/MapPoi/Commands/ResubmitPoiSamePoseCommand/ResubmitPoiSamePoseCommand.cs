using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// "Gửi kiểm lại cùng vị trí": after a FAIL caused by the robot, Staff send the same pose for a new check. One result per
/// revision stays the rule, so the current revision is copied unchanged into a new revision (same navigation fingerprint)
/// and that new revision is submitted, in the one transaction of <see cref="IPoiMutationCommand{TResponse}"/>.
/// </summary>
public sealed record ResubmitPoiSamePoseCommand(Guid ActorUserId, Guid ProposalId, SubmitPoiProposalRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
