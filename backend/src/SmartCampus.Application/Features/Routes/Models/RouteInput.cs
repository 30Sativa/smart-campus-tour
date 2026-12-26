namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteInput(
    string Name, string? Description, string MapKey, string MapFrame,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode,
    decimal? EndX, decimal? EndY, decimal? EndYaw, IReadOnlyList<RouteStopInput> Stops);
