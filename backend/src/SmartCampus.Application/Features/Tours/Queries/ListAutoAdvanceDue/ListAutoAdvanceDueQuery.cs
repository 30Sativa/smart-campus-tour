using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Abstractions.Tours;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.AutoAdvanceTour;

/// <summary>Tours whose automatic departure looks due, unlocked; each is decided again under its lock.</summary>
public sealed record ListAutoAdvanceDueQuery : IQuery<IReadOnlyList<Guid>>;
