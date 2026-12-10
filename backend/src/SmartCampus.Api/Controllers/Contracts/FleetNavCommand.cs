namespace SmartCampus.Api.Controllers;

public sealed record FleetNavCommand(Guid CommandId, string Kind, DateTimeOffset IssuedAt);
