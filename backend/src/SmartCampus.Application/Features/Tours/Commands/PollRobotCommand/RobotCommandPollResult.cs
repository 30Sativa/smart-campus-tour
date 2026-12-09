using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.FleetSync;
using SmartCampus.Application.Features.Mapping;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours.Commands.SweepRobotCommand;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.PollRobotCommand;

/// <param name="Mapping">Set for StartMapping/StopMapping (ADR-0092).</param>
public sealed record RobotCommandPollResult(RobotCommand? Command, MappingCommandWire? Mapping = null);
