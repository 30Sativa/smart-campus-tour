using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RobotCredentials;

public sealed class ChangeRobotCredentialCommandHandler(IPhysicalRobotCredentialManager manager)
    : IRequestHandler<ChangeRobotCredentialCommand, RobotCredentialChangeResult>
{
    public Task<RobotCredentialChangeResult> Handle(ChangeRobotCredentialCommand command, CancellationToken ct) =>
        manager.ChangeAsync(command.RobotCode.Trim(), command.Operation, command.RequestId,
            command.ActorUserId, command.Source, command.ExpectedConfigVersion, command.Reason, ct);
}
