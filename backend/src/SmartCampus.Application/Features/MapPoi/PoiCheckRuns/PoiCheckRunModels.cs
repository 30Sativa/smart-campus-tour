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
    DateTimeOffset? FinishedAt,
    string? StartedByName = null,
    string? PhotoRef = null);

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
            run.FinishedAt,
            StartedByName(run),
            run.PhotoRef);
    }

    // The starter is also the one who confirms on site, so the page names them while the robot drives.
    // Null when the user row was not loaded (a just-started run is read back through the list).
    private static string? StartedByName(PoiCheckRun run) =>
        run.StartedByUser is { } user
            ? string.IsNullOrWhiteSpace(user.FullName) ? user.Username : user.FullName
            : null;
}

/// <summary>ADR-0095, update 2026-12-10: the codes of the on-site confirmation.</summary>
public static class PoiCheckRunCodes
{
    /// <summary>403: only the Technical Staff member who pressed "Chạy tới điểm" confirms the run.</summary>
    public const string StarterOnly = "STARTER_ONLY";

    /// <summary>400: a PASS needs one on-site photo uploaded through the ADR-0078 evidence-photo upload.</summary>
    public const string PhotoRequired = "PHOTO_REQUIRED";

    /// <summary>The run's FailureCode when the starter answers "Không đạt" on site (replaces CAMERA_REJECTED for new rows).</summary>
    public const string OnSiteRejected = "ON_SITE_REJECTED";
}
