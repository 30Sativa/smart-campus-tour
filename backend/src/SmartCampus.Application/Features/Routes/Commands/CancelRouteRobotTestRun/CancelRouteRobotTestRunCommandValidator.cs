using FluentValidation;

namespace SmartCampus.Application.Features.Routes.Commands.CancelRouteRobotTestRun;

public sealed class CancelRouteRobotTestRunCommandValidator : AbstractValidator<CancelRouteRobotTestRunCommand>
{
    public CancelRouteRobotTestRunCommandValidator()
    {
        RuleFor(c => c.RunId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}
