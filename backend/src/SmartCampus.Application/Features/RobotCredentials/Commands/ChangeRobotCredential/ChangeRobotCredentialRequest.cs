using FluentValidation;
using MediatR;
using SmartCampus.Application.Common.Abstractions.FleetSync;
using SmartCampus.Application.Common.Abstractions.Messaging;

namespace SmartCampus.Application.Features.RobotCredentials;

public sealed record ChangeRobotCredentialRequest(Guid RequestId, int ExpectedConfigVersion, string? Reason = null);
