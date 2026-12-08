using SmartCampus.Application.Common.Models;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class ApprovePoiNarrationCommandValidator : AbstractValidator<ApprovePoiNarrationCommand>
{
    public ApprovePoiNarrationCommandValidator()
    {
        RuleFor(command => command.RevisionNumber).GreaterThan(0);
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
