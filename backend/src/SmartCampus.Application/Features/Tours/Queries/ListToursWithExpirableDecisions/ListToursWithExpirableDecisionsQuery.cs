using System.Text.Json;
using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.ExpirePendingDecisions;

/// <summary>Tours past T-24h with undecided items, unlocked. Each is decided again under its Tour lock.</summary>
public sealed record ListToursWithExpirableDecisionsQuery : IQuery<IReadOnlyList<Guid>>;
