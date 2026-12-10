using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteListItem(Guid Id, string Name, string? Description, string MapKey,
    string MapFrame, bool IsActive, int StopCount, DateTimeOffset CreatedAt, DateTimeOffset? UpdatedAt);
