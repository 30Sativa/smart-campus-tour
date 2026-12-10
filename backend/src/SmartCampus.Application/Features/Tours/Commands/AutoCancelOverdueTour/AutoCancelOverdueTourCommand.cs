using System.Text.Json;
using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.AutoCancelOverdueTour;

/// <summary>One Tour in its own transaction (ADR-0047). Safe to rerun and to race Staff Start/Cancel: the rule is decided under the lock.</summary>
public sealed record AutoCancelOverdueTourCommand(Guid TourId) : ITourMutationCommand<AutoCancelOutcome>;
