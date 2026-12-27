namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>One version of an area as the area actions need it: no package bytes.</summary>
public sealed record MapAreaVersionState(Guid Id, int VersionNumber, DateTimeOffset? RetiredAt);
