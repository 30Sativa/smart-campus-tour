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

/// <summary>"Dùng lại" lifts only the retirement; nothing else changes.</summary>
public sealed record ReactivatePoiProposalCommand(Guid ActorUserId, Guid ProposalId, ChangePoiProposalLifecycleRequest Request)
    : IPoiMutationCommand<PoiProposalView>, IPoiQueueCommand;
