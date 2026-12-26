namespace SmartCampus.Application.Features.MapPoi.Models;

/// <summary>How many rows "Xóa khu vực" removed.</summary>
public sealed record MapAreaDeletion(int DeletedVersionCount, int DeletedMappingSessionCount, int DeletedMappingCommandCount);
