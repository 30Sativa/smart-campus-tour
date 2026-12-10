using SmartCampus.Application.Common.Models;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class SavePoiNarrationDraftCommandValidator : AbstractValidator<SavePoiNarrationDraftCommand>
{
    public SavePoiNarrationDraftCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        PoiNarrationRules.AddTextRules(RuleFor(command => command.Request.NarrationText));
    }
}
