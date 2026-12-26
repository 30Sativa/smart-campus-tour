namespace SmartCampus.Api.Controllers.Contracts;

public sealed record AuthResponse(string AccessToken, Guid UserId, string Username, string Role);
