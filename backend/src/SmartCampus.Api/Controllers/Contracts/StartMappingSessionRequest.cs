namespace SmartCampus.Api.Controllers.Contracts;

public sealed record StartMappingSessionRequest(Guid RequestId, Guid RobotId, string? AreaKey, NewMappingAreaRequest? NewArea);
