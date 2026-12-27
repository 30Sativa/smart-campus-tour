namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record ActiveMapPackageMatch(Guid MapVersionId, string AreaKey, string AreaDisplayName, int VersionNumber);
