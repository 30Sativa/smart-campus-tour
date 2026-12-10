using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteNavigationConfiguration(Guid MapVersionId, byte[] MapPackageSha256,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode, decimal? EndX, decimal? EndY,
    decimal? EndYaw, IReadOnlyList<RouteNavigationStopConfiguration> Stops,
    // ADR-0065: switching the vote flag changes the path, so it needs its own test runs.
    bool ViewerChoosesNextStop = false);
