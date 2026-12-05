using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.MapPoi;

/// <summary>ADR-0083: the display name changes at any time; the robot code never does.</summary>
public sealed record RenamePhysicalRobotRequest(Guid RequestId, string ExpectedRowVersion, string DisplayName);
public sealed record RobotRenameResult(Guid Id, string RobotCode, string DisplayName, string RowVersion);

public sealed record RenamePhysicalRobotCommand(Guid RobotId, Guid ActorUserId, RenamePhysicalRobotRequest Request)
    : ICommand<RobotRenameResult>;

public sealed class RenamePhysicalRobotValidator : AbstractValidator<RenamePhysicalRobotCommand>
{
    public RenamePhysicalRobotValidator()
    {
        RuleFor(command => command.RobotId).NotEmpty();
        RuleFor(command => command.ActorUserId).NotEmpty();
        RuleFor(command => command.Request.RequestId).NotEmpty();
        RuleFor(command => command.Request.ExpectedRowVersion).NotEmpty();
        RuleFor(command => command.Request.DisplayName).ApplyRobotDisplayNameRules();
    }
}

/// <summary>
/// The name is display only, so a robot in a running Tour, out of use or held for inspection can be renamed; nothing about
/// dispatch, readiness or Fleet Sync reads it.
/// </summary>
public sealed class RenamePhysicalRobotHandler(IRobotLifecycleManager manager)
    : IRequestHandler<RenamePhysicalRobotCommand, RobotRenameResult>
{
    public Task<RobotRenameResult> Handle(RenamePhysicalRobotCommand command, CancellationToken ct) =>
        manager.RenameAsync(command.RobotId, command.ActorUserId, command.Request.RequestId,
            command.Request.ExpectedRowVersion, command.Request.DisplayName.Trim(), ct);
}
