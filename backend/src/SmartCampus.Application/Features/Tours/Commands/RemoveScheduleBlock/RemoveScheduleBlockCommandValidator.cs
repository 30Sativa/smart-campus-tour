using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;

namespace SmartCampus.Application.Features.Tours.Commands.RemoveScheduleBlock;

public sealed class RemoveScheduleBlockCommandValidator : AbstractValidator<RemoveScheduleBlockCommand>
{
    public RemoveScheduleBlockCommandValidator()
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.Request.RequestId).NotEmpty();
    }
}
