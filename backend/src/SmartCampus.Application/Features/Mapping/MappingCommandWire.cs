namespace SmartCampus.Application.Features.Mapping;

/// <summary>The wire detail of a StartMapping/StopMapping (ADR-0092).</summary>
public sealed record MappingCommandWire(Guid MappingSessionId, string AreaKey, bool Discard);
