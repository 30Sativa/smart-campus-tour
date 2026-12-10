using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Tours.Commands.RemoveScheduleBlock;

public sealed record RemoveScheduleBlockCommand(Guid Id, Guid Actor, RemoveScheduleBlockRequest Request) : ITourMutationCommand<Unit>;
