namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>ADR-0092: start "robot map" for one mapping session (docs/contracts/fleet-commands/v1).</summary>
public sealed record FleetStartMappingCommand(Guid CommandId, string Kind, Guid MappingSessionId, string AreaKey, DateTimeOffset IssuedAt);
