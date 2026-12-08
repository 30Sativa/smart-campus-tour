using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours.Commands.SweepRobotCommand;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.PollRobotCommand;

/// <summary>The robot asks for its current command; <paramref name="RobotCode"/> comes from robot authentication.</summary>
public sealed record PollRobotCommandCommand(string RobotCode, Guid StreamId) : ITourMutationCommand<RobotCommandPollResult>;
