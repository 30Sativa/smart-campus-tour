using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.RecoverTourAfterRestart;

public sealed record RecoverTourAfterRestartCommand(Guid TourId) : ITourMutationCommand<bool>;
