using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi;

public sealed class DeleteMapAreaCommandValidator : AbstractValidator<DeleteMapAreaCommand>
{
    public DeleteMapAreaCommandValidator()
    {
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.AreaKey).NotEmpty().MaximumLength(100);
    }
}
