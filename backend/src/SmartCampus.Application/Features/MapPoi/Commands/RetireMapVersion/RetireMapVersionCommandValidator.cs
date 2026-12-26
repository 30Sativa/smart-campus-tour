using FluentValidation;

namespace SmartCampus.Application.Features.MapPoi.Commands.RetireMapVersion;

public sealed class RetireMapVersionCommandValidator : AbstractValidator<RetireMapVersionCommand>
{
    public RetireMapVersionCommandValidator()
    {
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.Request.Reason).Must(reason => !string.IsNullOrWhiteSpace(reason))
            .WithMessage("Cần nhập lý do ngừng sử dụng.");
        RuleFor(command => command.Request.Reason).Must(reason => reason is null || reason.Trim().Length <= 500)
            .WithMessage("Lý do tối đa 500 ký tự.");
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
    }
}
