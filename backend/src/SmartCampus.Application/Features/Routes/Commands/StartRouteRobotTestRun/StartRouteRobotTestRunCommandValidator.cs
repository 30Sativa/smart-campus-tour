using FluentValidation;

namespace SmartCampus.Application.Features.Routes.Commands.StartRouteRobotTestRun;

public sealed class StartRouteRobotTestRunCommandValidator : AbstractValidator<StartRouteRobotTestRunCommand>
{
    public StartRouteRobotTestRunCommandValidator()
    {
        RuleFor(c => c.RouteRevisionId).NotEmpty();
        RuleFor(c => c.ActorUserId).NotEmpty();
    }
}
