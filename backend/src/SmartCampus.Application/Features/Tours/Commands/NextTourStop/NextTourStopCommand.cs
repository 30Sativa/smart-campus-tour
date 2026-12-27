using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.NextTourStop;

public sealed record NextTourStopCommand(Guid Id, Guid Actor, NextTourStopRequest Request) : ITourMutationCommand<TourMutationResult>;
