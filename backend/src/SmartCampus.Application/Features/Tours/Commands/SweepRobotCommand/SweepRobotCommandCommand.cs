using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SweepRobotCommand;

/// <summary>One transition in its own transaction. Safe to rerun and to run from two sweepers at once: the rule is decided under the locks.</summary>
public sealed record SweepRobotCommandCommand(Guid CommandId) : ITourMutationCommand<bool>;
