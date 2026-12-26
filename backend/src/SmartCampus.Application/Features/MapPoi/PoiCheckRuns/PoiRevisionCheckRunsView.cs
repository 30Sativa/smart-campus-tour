namespace SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

public sealed record PoiRevisionCheckRunsView(
    Guid PoiRevisionId,
    bool CanStart,
    string? BlockerCode,
    string? BlockerMessage,
    string MapAreaName,
    int MapVersionNumber,
    Guid? ReadyRobotId,
    string? ReadyRobotCode,
    string? ReadyRobotDisplayName,
    IReadOnlyList<PoiCheckRunView> Runs);
