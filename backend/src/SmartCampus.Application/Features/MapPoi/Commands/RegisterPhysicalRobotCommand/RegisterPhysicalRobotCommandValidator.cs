using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class RegisterPhysicalRobotCommandValidator : AbstractValidator<RegisterPhysicalRobotCommand>
{
    public RegisterPhysicalRobotCommandValidator()
    {
        RuleFor(command => command.Request.DisplayName).ApplyRobotDisplayNameRules();
        RuleFor(command => command.ActorUserId).NotEmpty();
    }
}
