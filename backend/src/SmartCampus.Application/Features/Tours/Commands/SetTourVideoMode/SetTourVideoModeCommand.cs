using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SetTourVideoMode;

/// <summary>ADR-0075: the Operator switches what Viewers of a RUNNING Tour watch, the live picture or the fallback video.</summary>
public sealed record SetTourVideoModeCommand(Guid Id, Guid Actor, string Mode, string Reason) : ITourMutationCommand<TourMutationResult>;
