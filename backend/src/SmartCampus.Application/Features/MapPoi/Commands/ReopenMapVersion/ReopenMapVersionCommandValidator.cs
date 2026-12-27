using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.ReopenMapVersion;

public sealed class ReopenMapVersionCommandValidator : AbstractValidator<ReopenMapVersionCommand>
{
    public ReopenMapVersionCommandValidator() => RuleFor(command => command.ActorUserId).NotEmpty();
}
