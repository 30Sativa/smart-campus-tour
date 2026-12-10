using System.Text.Json;
using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.ExpirePendingDecisions;

/// <summary>One Tour in its own transaction (BR-05, ADR-0048). A second run finds nothing left to change.</summary>
public sealed record ExpirePendingDecisionsCommand(Guid TourId) : ITourMutationCommand<int>;
