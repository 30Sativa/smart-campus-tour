using FluentValidation;

namespace SmartCampus.Application.Features.FleetCommands.Commands.PollRobotCommand;

public sealed class PollRobotCommandCommandValidator : AbstractValidator<PollRobotCommandCommand>
{
    public PollRobotCommandCommandValidator()
    {
        RuleFor(c => c.RobotCode).NotEmpty();
        RuleFor(c => c.StreamId).NotEmpty();
    }
}
