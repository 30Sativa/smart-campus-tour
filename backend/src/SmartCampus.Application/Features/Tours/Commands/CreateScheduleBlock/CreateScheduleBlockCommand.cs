using System.Globalization;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.CreateScheduleBlock;

public sealed record CreateScheduleBlockCommand(Guid Actor, CreateScheduleBlockRequest Request) : ITourMutationCommand<TourShiftBlockView>;
