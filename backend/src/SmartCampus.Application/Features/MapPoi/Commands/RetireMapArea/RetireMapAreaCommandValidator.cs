using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.RetireMapArea;

public sealed class RetireMapAreaCommandValidator : AbstractValidator<RetireMapAreaCommand>
{
    public RetireMapAreaCommandValidator()
    {
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.AreaKey).NotEmpty().MaximumLength(100);
        RuleFor(command => command.Request.Reason).Must(reason => reason is null || reason.Trim().Length <= 500)
            .WithMessage("Lý do tối đa 500 ký tự.");
    }
}
