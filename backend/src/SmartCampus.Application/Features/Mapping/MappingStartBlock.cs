namespace SmartCampus.Application.Features.Mapping;

/// <summary>Why a scan cannot start on this robot now: the 409 code and its Vietnamese message.</summary>
public sealed record MappingStartBlock(string Code, string Message);
