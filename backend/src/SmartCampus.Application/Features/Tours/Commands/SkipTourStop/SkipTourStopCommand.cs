using SmartCampus.Application.Common.Models;
using FluentValidation;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Registrations;

namespace SmartCampus.Application.Features.Tours.Commands.SkipTourStop;

public sealed record SkipTourStopCommand(Guid Id, Guid Actor, SkipTourStopRequest Request) : ITourMutationCommand<TourMutationResult>;
