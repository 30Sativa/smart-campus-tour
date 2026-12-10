using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiCheckRunView(
    Guid Id,
    Guid PoiRevisionId,
    Guid ProposalId,
    Guid MapVersionId,
    Guid PhysicalRobotId,
    string RobotCode,
    string? RobotDisplayName,
    Guid RobotCommandId,
    Guid StartedByUserId,
    DateTimeOffset StartedAt,
    string Status,
    double? ArrivedX,
    double? ArrivedY,
    double? ArrivedYawDeg,
    double? DistanceErrorM,
    double? YawErrorDeg,
    string? FailureCode,
    string? FailureMessage,
    DateTimeOffset? CameraConfirmedAt,
    Guid? CameraConfirmedByUserId,
    string? CameraNote,
    string? Result,
    DateTimeOffset? FinishedAt);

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

public static class PoiCheckRunMapper
{
    public static PoiCheckRunView ToView(PoiCheckRun run, Robot? robot = null)
    {
        var r = robot ?? run.PhysicalRobot;
        return new PoiCheckRunView(
            run.Id,
            run.PoiRevisionId,
            run.ProposalId,
            run.MapVersionId,
            run.PhysicalRobotId,
            r.RobotCode,
            r.DisplayName,
            run.RobotCommandId,
            run.StartedByUserId,
            run.StartedAt,
            run.Status,
            run.ArrivedX,
            run.ArrivedY,
            run.ArrivedYawDeg,
            run.DistanceErrorM,
            run.YawErrorDeg,
            run.FailureCode,
            run.FailureMessage,
            run.CameraConfirmedAt,
            run.CameraConfirmedByUserId,
            run.CameraNote,
            run.Result,
            run.FinishedAt);
    }
}
