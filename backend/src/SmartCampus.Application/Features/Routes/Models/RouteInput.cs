using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteInput(
    string Name, string? Description, string MapKey, string MapFrame,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode,
    decimal? EndX, decimal? EndY, decimal? EndYaw, IReadOnlyList<RouteStopInput> Stops);
