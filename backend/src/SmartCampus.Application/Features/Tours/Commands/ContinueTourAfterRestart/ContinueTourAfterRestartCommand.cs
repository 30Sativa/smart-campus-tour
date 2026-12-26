using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.ContinueTourAfterRestart;

public sealed record ContinueTourAfterRestartCommand(Guid Id, Guid Actor, ContinueTourAfterRestartRequest Request) : ITourMutationCommand<TourMutationResult>;
