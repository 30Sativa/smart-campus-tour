namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteDetails(Guid Id, string Name, string? Description, string MapKey,
    string MapFrame, bool IsActive, int StopCount, DateTimeOffset CreatedAt, DateTimeOffset? UpdatedAt,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode, decimal? EndX, decimal? EndY,
    decimal? EndYaw, IReadOnlyList<RouteStopDetails> Stops, string Version, RouteUsage Usage,
    IReadOnlyList<string> ConfigurationIssues, IReadOnlyList<string> AvailabilityIssues);
