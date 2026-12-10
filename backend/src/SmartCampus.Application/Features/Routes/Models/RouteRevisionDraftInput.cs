using SmartCampus.Domain.Entities;
using SmartCampus.Application.Common.Models;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteRevisionDraftInput(
    Guid RequestId, int ExpectedCurrentRevision, string Name, string? Description, Guid MapVersionId,
    decimal StartX, decimal StartY, decimal StartYaw, string EndMode,
    decimal? EndX, decimal? EndY, decimal? EndYaw,
    IReadOnlyList<RouteRevisionStopInput> Stops,
    // ADR-0065 "Cho Viewer chọn điểm tiếp theo": the route's POIs, the first fixed, dwell >= 30 s, return to start.
    bool ViewerChoosesNextStop = false);
