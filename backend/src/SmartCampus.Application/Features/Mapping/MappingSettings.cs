namespace SmartCampus.Application.Features.Mapping;

/// <summary>Configuration section <c>Mapping</c> (ADR-0092).</summary>
public sealed class MappingSettings
{
    public const int PreviewMaxSide = 512;
    public const int PreviewMaxBytes = 200 * 1024;

    public MappingSettings(int abandonAfterMinutes = 10, int previewMinimumGapMilliseconds = 1000, int previewTouchSeconds = 30,
        int onlineWindowSeconds = 30)
    {
        if (abandonAfterMinutes <= 0) throw new InvalidOperationException("Mapping:AbandonAfterMinutes must be positive.");
        if (previewMinimumGapMilliseconds < 0) throw new InvalidOperationException("Mapping:PreviewMinimumGapMilliseconds must not be negative.");
        if (previewTouchSeconds <= 0) throw new InvalidOperationException("Mapping:PreviewTouchSeconds must be positive.");
        AbandonAfter = TimeSpan.FromMinutes(abandonAfterMinutes);
        PreviewMinimumGap = TimeSpan.FromMilliseconds(previewMinimumGapMilliseconds);
        PreviewTouchInterval = TimeSpan.FromSeconds(previewTouchSeconds);
        if (onlineWindowSeconds <= 0) throw new InvalidOperationException("Mapping:OnlineWindowSeconds must be positive.");
        OnlineWindow = TimeSpan.FromSeconds(onlineWindowSeconds);
    }

    /// <summary>A RUNNING session whose robot sent neither a preview nor telemetry for this long fails with ROBOT_LOST.</summary>
    public TimeSpan AbandonAfter { get; }

    /// <summary>Frames closer than this to the previous accepted one are dropped (at most one per second).</summary>
    public TimeSpan PreviewMinimumGap { get; }

    /// <summary>How often MappingSessions.LastPreviewAt is written; the frame itself stays in memory.</summary>
    public TimeSpan PreviewTouchInterval { get; }

    /// <summary>A scan starts only when the robot polled the command queue within this window (ROBOT_OFFLINE otherwise).</summary>
    public TimeSpan OnlineWindow { get; }
}
