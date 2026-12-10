using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RobotCredentials;

public sealed record ChangeRobotCredentialCommand(
    string RobotCode, Guid? ActorUserId, Guid RequestId, string? ExpectedRowVersion,
    string? Reason, RobotCredentialOperation Operation, string Source = "WEB")
    : ICommand<RobotCredentialChangeResult>;
