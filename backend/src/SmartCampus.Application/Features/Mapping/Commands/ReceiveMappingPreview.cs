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
public sealed record ReceiveMappingPreviewCommand(string RobotCode, Guid MappingSessionId, DateTimeOffset CapturedAt, byte[] Png)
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

        var robot = await sessions.FindPhysicalRobotByCodeAsync(command.RobotCode, ct);
        var session = await sessions.ReadAsync(command.MappingSessionId, ct);
        if (robot is null || session is null || session.RobotId != robot.Id)
            throw new NotFoundException("Không tìm thấy phiên quét của robot này.", NotFoundCode);
        if (session.State != MappingSessionStates.Running)
            throw new ConflictException("Phiên quét không còn chạy.", NotRunningCode);

        var now = clock.GetUtcNow();
        var previous = previews.Get(session.Id);
        if (!previews.TryPut(session.Id, new MappingPreviewFrame(command.Png, size.Width, size.Height, command.CapturedAt, now), settings.PreviewMinimumGap))
            return new(false);
        var lastTouch = previous?.ReceivedAt ?? session.LastPreviewAt;
        if (lastTouch is null || now - lastTouch.Value >= settings.PreviewTouchInterval || session.LastPreviewAt is null ||
            now - session.LastPreviewAt.Value >= settings.PreviewTouchInterval)
            await sessions.TouchPreviewAsync(session.Id, now, ct);
        events.PreviewUpdated(session.Id, command.CapturedAt);
        return new(true);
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
