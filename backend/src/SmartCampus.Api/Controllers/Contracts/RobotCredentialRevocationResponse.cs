namespace SmartCampus.Api.Controllers.Contracts;

public sealed record RobotCredentialRevocationResponse(string RobotCode, string Status, string? Hint);
