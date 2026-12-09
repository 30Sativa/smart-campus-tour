using FluentValidation;
using FluentValidation.Results;
using MediatR;
using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Application.Common.Abstractions.Messaging;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping.Commands;

/// <summary>A preview frame from the robot (robot credential); <paramref name="RobotCode"/> comes from robot authentication.</summary>
/// <paramref name="Grid"/> and <paramref name="Pose"/> are optional: a bridge older than them sends only the PNG.
public sealed record ReceiveMappingPreviewCommand(string RobotCode, Guid MappingSessionId, DateTimeOffset CapturedAt, byte[] Png,
    MappingPreviewGrid? Grid = null, MappingRobotPose? Pose = null)
    : ICommand<MappingPreviewAck>;

public sealed record MappingPreviewAck(bool Accepted);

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

/// <summary>Width and height from a PNG signature and IHDR chunk; null when it is not a PNG.</summary>
public static class PngHeader
{
    private static readonly byte[] Signature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    public static (int Width, int Height)? Read(ReadOnlySpan<byte> png)
    {
        if (png.Length < 24 || !png[..8].SequenceEqual(Signature) || !png.Slice(12, 4).SequenceEqual("IHDR"u8)) return null;
        var width = System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(png.Slice(16, 4));
        var height = System.Buffers.Binary.BinaryPrimitives.ReadInt32BigEndian(png.Slice(20, 4));
        return width > 0 && height > 0 ? (width, height) : null;
    }
}
