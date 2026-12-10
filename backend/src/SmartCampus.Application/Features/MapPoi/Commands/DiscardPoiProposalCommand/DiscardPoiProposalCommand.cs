using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// Hides a POI proposal that no route revision uses (ADR-0051, amended by ADR-0062): one that never passed, or one that
/// passed but none of whose revisions is a stop of any route revision. Nothing is deleted: revisions, submissions,
/// results and import receipts stay as history. SaveRouteRevision takes the same proposal row lock before it checks
/// DiscardedAt, so a route saved at the same time either commits first (and this refuses) or sees the discard.
/// </summary>
public sealed record DiscardPoiProposalCommand(Guid ActorUserId, Guid ProposalId, DiscardPoiProposalRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
