namespace SmartCampus.Api.Controllers.Contracts;

public sealed record RobotCredentialSecretResponse(string Secret, string Hint, DateTimeOffset IssuedAt);
