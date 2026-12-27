using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands.ReceiveMappingPreview;

/// <summary>
/// Keeps only the newest frame in memory (ADR-0092 decision 9): never stored, at most one per second, ≤ 512 px and ≤ 200 KB.
/// LastPreviewAt is written every <see cref="MappingSettings.PreviewTouchInterval"/> so the sweeper sees a live robot.
/// </summary>
public sealed class ReceiveMappingPreviewCommandHandler(IMappingSessionRepository sessions, IMappingPreviewStore previews,
    MappingEventQueue events, MappingSettings settings, TimeProvider clock) : IRequestHandler<ReceiveMappingPreviewCommand, MappingPreviewAck>
{
    public const string InvalidCode = "PREVIEW_INVALID";
    public const string NotFoundCode = "MAPPING_SESSION_NOT_FOUND";
    public const string NotRunningCode = "MAPPING_SESSION_NOT_RUNNING";

    public async Task<MappingPreviewAck> Handle(ReceiveMappingPreviewCommand command, CancellationToken ct)
    {
        if (command.Png.Length is 0 or > MappingSettings.PreviewMaxBytes ||
            PngHeader.Read(command.Png) is not { } size || size.Width > MappingSettings.PreviewMaxSide || size.Height > MappingSettings.PreviewMaxSide)
            throw new ValidationException([new ValidationFailure("png",
                $"Ảnh xem trước phải là PNG, cạnh dài tối đa {MappingSettings.PreviewMaxSide} px và tối đa {MappingSettings.PreviewMaxBytes / 1024} KB.")
                { ErrorCode = InvalidCode }]);
        if (InvalidMetadata(command.Grid, command.Pose) is { } problem)
            throw new ValidationException([new ValidationFailure(problem.Field, problem.Message) { ErrorCode = InvalidCode }]);

        var robot = await sessions.FindPhysicalRobotByCodeAsync(command.RobotCode, ct);
        var session = await sessions.ReadAsync(command.MappingSessionId, ct);
        if (robot is null || session is null || session.RobotId != robot.Id)
            throw new NotFoundException("Không tìm thấy phiên quét của robot này.", NotFoundCode);
        if (session.State != MappingSessionStates.Running)
            throw new ConflictException("Phiên quét không còn chạy.", NotRunningCode);

        var now = clock.GetUtcNow();
        var previous = previews.Get(session.Id);
        // The scan stands still while the number of known cells stays the same; a restart starts the count again.
        DateTimeOffset? lastMapChangeAt = command.Grid is null ? null
            : previous?.Grid is { } before && before.KnownCells == command.Grid.KnownCells ? previous.LastMapChangeAt ?? now : now;
        if (!previews.TryPut(session.Id, new MappingPreviewFrame(command.Png, size.Width, size.Height, command.CapturedAt, now,
                command.Grid, command.Pose, lastMapChangeAt), settings.PreviewMinimumGap))
            return new(false);
        var lastTouch = previous?.ReceivedAt ?? session.LastPreviewAt;
        if (lastTouch is null || now - lastTouch.Value >= settings.PreviewTouchInterval || session.LastPreviewAt is null ||
            now - session.LastPreviewAt.Value >= settings.PreviewTouchInterval)
            await sessions.TouchPreviewAsync(session.Id, now, ct);
        events.PreviewUpdated(session.Id, command.CapturedAt);
        return new(true);
    }

    public const int MaxGridSide = 100_000;

    /// <summary>A robot bug, not a missing TF: a bridge without the TF leaves <c>robotPose</c> out instead.</summary>
    public static (string Field, string Message)? InvalidMetadata(MappingPreviewGrid? grid, MappingRobotPose? pose)
    {
        if (grid is not null)
        {
            if (grid.Width is <= 0 or > MaxGridSide || grid.Height is <= 0 or > MaxGridSide)
                return ("grid", $"grid.width và grid.height phải từ 1 đến {MaxGridSide}.");
            if (!double.IsFinite(grid.Resolution) || grid.Resolution <= 0 || !double.IsFinite(grid.OriginX) || !double.IsFinite(grid.OriginY))
                return ("grid", "grid.resolution phải dương; originX, originY phải là số.");
            if (grid.CellsPerPixel < 1 || grid.KnownCells < 0 || grid.KnownCells > (long)grid.Width * grid.Height)
                return ("grid", "grid.cellsPerPixel phải ≥ 1 và grid.knownCells trong khoảng 0 đến width·height.");
        }
        if (pose is not null && (!double.IsFinite(pose.X) || !double.IsFinite(pose.Y) || !double.IsFinite(pose.Yaw)))
            return ("robotPose", "robotPose.x, y, yaw phải là số.");
        return null;
    }
}
