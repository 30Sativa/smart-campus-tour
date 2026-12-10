using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SweepRobotCommand;

/// <summary>Open commands that look due, unlocked. Each is decided again under its locks, so a stale answer does nothing.</summary>
public sealed record ListDueRobotCommandsQuery : IQuery<IReadOnlyList<Guid>>;
