using SmartCampus.Application.Common.Models;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>
/// "Ngưng dùng" for a POI that once passed and that a route revision uses, so it cannot be discarded (ADR-0062).
/// Saved routes and Tours keep their stops; the POI takes no new revision, submission, result, narration change or
/// import, leaves the verification queue, and SaveRouteRevision refuses it until it is reactivated.
/// </summary>
public sealed record RetirePoiProposalCommand(Guid ActorUserId, Guid ProposalId, ChangePoiProposalLifecycleRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
