using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.SkipTourStop;

public sealed record SkipTourStopCommand(Guid Id, Guid Actor, SkipTourStopRequest Request) : ITourMutationCommand<TourMutationResult>;
