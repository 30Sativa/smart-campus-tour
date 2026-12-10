using System.Text.Json;
using MediatR;
using Microsoft.Extensions.Logging;
using SmartCampus.Application.Common.Abstractions.Invitations;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.AutoCancelOverdueTour;

/// <summary>SCHEDULED/READY Tours whose robot hold looks over, unlocked. Each is decided again under its Tour lock.</summary>
public sealed record ListOverdueUnstartedToursQuery : IQuery<IReadOnlyList<Guid>>;
