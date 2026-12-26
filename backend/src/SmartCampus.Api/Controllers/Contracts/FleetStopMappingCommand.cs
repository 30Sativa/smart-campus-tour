namespace SmartCampus.Api.Controllers.Contracts;

/// <summary>ADR-0092: stop "robot map"; <paramref name="Discard"/> stops without saving or uploading a package.</summary>
public sealed record FleetStopMappingCommand(Guid CommandId, string Kind, Guid MappingSessionId, string AreaKey, bool Discard, DateTimeOffset IssuedAt);
