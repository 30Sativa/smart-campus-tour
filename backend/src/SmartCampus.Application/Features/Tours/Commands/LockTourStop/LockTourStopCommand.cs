using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Application.Features.Tours.Commands.RetryTourLeg;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.LockTourStop;

/// <summary>The Operator locks (<paramref name="Locked"/> true) or unlocks a POI of a running voting Tour (ADR-0065 rule 8).</summary>
public sealed record LockTourStopCommand(Guid Id, Guid StopId, Guid Actor, bool Locked, string Reason) : ITourMutationCommand<TourMutationResult>;
