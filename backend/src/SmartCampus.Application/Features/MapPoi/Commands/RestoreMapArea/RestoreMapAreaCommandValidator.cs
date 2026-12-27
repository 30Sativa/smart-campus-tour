using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.RestoreMapArea;

public sealed class RestoreMapAreaCommandValidator : AbstractValidator<RestoreMapAreaCommand>
{
    public RestoreMapAreaCommandValidator()
    {
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.AreaKey).NotEmpty().MaximumLength(100);
    }
}
