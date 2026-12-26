using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Features.Tours.Models;

namespace SmartCampus.Application.Features.Tours.Commands.CreateScheduleBlock;

public sealed record CreateScheduleBlockCommand(Guid Actor, CreateScheduleBlockRequest Request) : ITourMutationCommand<TourShiftBlockView>;
