using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record ActiveMapPackageMatch(Guid MapVersionId, string AreaKey, string AreaDisplayName, int VersionNumber);
