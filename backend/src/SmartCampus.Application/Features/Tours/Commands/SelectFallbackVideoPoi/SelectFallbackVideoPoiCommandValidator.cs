using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Registrations;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Tours.Commands.SelectFallbackVideoPoi;

public sealed class SelectFallbackVideoPoiCommandValidator : AbstractValidator<SelectFallbackVideoPoiCommand>
{
    public SelectFallbackVideoPoiCommandValidator()
    {
        RuleFor(c => c.Id).NotEmpty();
        RuleFor(c => c.Actor).NotEmpty();
        RuleFor(c => c.RevisionStopId).NotEmpty();
    }
}
