namespace SmartCampus.Api.Controllers;

/// <summary>ADR-0092: start "robot map" for one mapping session (docs/contracts/fleet-commands/v1).</summary>
public sealed record FleetStartMappingCommand(Guid CommandId, string Kind, Guid MappingSessionId, string AreaKey, DateTimeOffset IssuedAt);

/// <summary>ADR-0092: stop "robot map"; <paramref name="Discard"/> stops without saving or uploading a package.</summary>
public sealed record FleetStopMappingCommand(Guid CommandId, string Kind, Guid MappingSessionId, string AreaKey, bool Discard, DateTimeOffset IssuedAt);
