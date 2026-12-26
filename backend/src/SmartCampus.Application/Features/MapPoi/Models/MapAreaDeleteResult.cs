namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record MapAreaDeleteResult(string AreaKey, string DisplayName, int DeletedVersionCount, int DeletedMappingSessionCount);
