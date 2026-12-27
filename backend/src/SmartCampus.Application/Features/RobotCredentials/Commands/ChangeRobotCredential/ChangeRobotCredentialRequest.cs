namespace SmartCampus.Application.Features.RobotCredentials.Commands.ChangeRobotCredential;

public sealed record ChangeRobotCredentialRequest(Guid RequestId, int ExpectedConfigVersion, string? Reason = null);
