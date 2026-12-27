namespace SmartCampus.Application.Features.RobotCredentials.Commands.ChangeRobotCredential;

public sealed record RevokeRobotCredentialRequest(Guid RequestId, string Reason, int ExpectedConfigVersion);
