using FluentValidation;
using SmartCampus.Application.Features.MapPoi.Common;

namespace SmartCampus.Application.Features.MapPoi.Commands.CreatePoiRevision;

public sealed class CreatePoiRevisionCommandValidator : AbstractValidator<CreatePoiRevisionCommand>
{
    public CreatePoiRevisionCommandValidator()
    {
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedCurrentRevision).GreaterThan(0);
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
        RuleFor(command => command.Request.Draft.MapVersionId).NotEmpty();
        MapPoiValidationRules.AddDraftRules(RuleFor(command => command.Request.Draft));
    }
}
