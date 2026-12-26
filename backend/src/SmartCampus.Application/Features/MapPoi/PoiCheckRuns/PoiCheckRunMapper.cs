using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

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
