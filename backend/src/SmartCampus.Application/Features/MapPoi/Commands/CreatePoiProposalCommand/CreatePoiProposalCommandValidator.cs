using SmartCampus.Application.Common.Models;
using System.Security.Cryptography;
using System.Text.Json;
using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.Routes;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class CreatePoiProposalCommandValidator : AbstractValidator<CreatePoiProposalCommand>
{
    public CreatePoiProposalCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.Draft.MapVersionId).NotEmpty();
        MapPoiValidationRules.AddDraftRules(RuleFor(command => command.Request.Draft));
        // ADR-0079: a POI made with the form is created with its first narration draft.
        RuleFor(command => command.Request.Narration)
            .Must(narration => !string.IsNullOrWhiteSpace(narration?.NarrationText))
            .WithMessage(MapPoiErrorCodes.NarrationRequiredMessage)
            .WithErrorCode(MapPoiErrorCodes.NarrationRequired);
        When(command => !string.IsNullOrWhiteSpace(command.Request.Narration?.NarrationText),
            () => PoiNarrationRules.AddTextRules(RuleFor(command => command.Request.Narration!.NarrationText)));
    }
}
