namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteListItem(Guid Id, string Name, string? Description, string MapKey,
    string MapFrame, bool IsActive, int StopCount, DateTimeOffset CreatedAt, DateTimeOffset? UpdatedAt);
