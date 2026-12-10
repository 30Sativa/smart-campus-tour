using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ReopenMapVersionCommandValidator : AbstractValidator<ReopenMapVersionCommand>
{
    public ReopenMapVersionCommandValidator() => RuleFor(command => command.ActorUserId).NotEmpty();
}
