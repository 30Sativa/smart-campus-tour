using SmartCampus.Application.Common.Abstractions.Mapping;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>
/// One mapping session for the Technical Staff screens (ADR-0092). The live fields (<see cref="LastPollAt"/>, grid, pose and
/// preview image) come from memory, like the preview frame itself: null after an API restart until the robot sends again.
/// </summary>
public sealed record MappingSessionView(
    Guid Id, Guid RobotId, string RobotCode, string? RobotDisplayName, string AreaKey, string AreaName, string State,
    string? EndReason, string? EndNote, DateTimeOffset StartedAt, Guid StartedByUserId, string? StartedByName,
    DateTimeOffset? EndedAt, DateTimeOffset? FirstPreviewAt, DateTimeOffset? LastPreviewAt, Guid? ResultMapVersionId, int? ResultVersionNumber,
    bool RobotMapRunning, string RowVersion,
    MappingCommandStatusView? StartCommand = null,
    MappingCommandStatusView? StopCommand = null,
    DateTimeOffset? LastPollAt = null,
    int? KnownCells = null,
    double? Resolution = null,
    DateTimeOffset? LastMapChangeAt = null,
    MappingRobotPose? RobotPose = null,
    MappingPreviewImageView? PreviewImage = null,
    bool ReassignRobotAfterSave = false,
    int? ReplacedVersionNumber = null,
    string? ReassignedRobotCode = null)
{
    /// <param name="preview">The newest preview frame in memory, if any.</param>
    /// <param name="lastPollAt">The robot's newest Fleet Commands poll with its current key (in memory), if known.</param>
    public static MappingSessionView From(MappingSession session, IReadOnlyList<RobotCommand> commands, MappingPreviewFrame? preview = null,
        DateTimeOffset? lastPollAt = null) => new(
        session.Id, session.RobotId, session.Robot.RobotCode, session.Robot.DisplayName, session.AreaKey,
        session.AreaKeyNavigation.DisplayName, session.State, session.EndReason, session.EndNote, session.StartedAt,
        session.StartedByUserId, session.StartedByUser?.FullName, session.EndedAt, session.FirstPreviewAt,
        preview?.ReceivedAt ?? session.LastPreviewAt,
        session.ResultMapVersionId, session.ResultMapVersion?.VersionNumber, MappingSessionLifecycle.RobotMapRunning(session, commands),
        Convert.ToBase64String(session.RowVersion ?? []),
        MappingCommandStatusView.Of(commands, session.StartCommandId),
        MappingCommandStatusView.Of(commands, session.StopCommandId),
        lastPollAt,
        preview?.Grid?.KnownCells,
        preview?.Grid?.Resolution,
        preview?.LastMapChangeAt,
        preview?.Pose,
        preview is null ? null : MappingPreviewImageView.Of(preview),
        session.ReassignRobotAfterSave,
        session.ReplacedMapVersion?.VersionNumber,
        TookResult(session) ? session.Robot.RobotCode : null);

    /// <summary>The scanning robot moved to the new version: planned at the start (Rule A1) or because it holds it now (ADR-0101).</summary>
    private static bool TookResult(MappingSession session) => session.State == MappingSessionStates.Completed &&
        (session.ReassignRobotAfterSave ||
         session.ResultMapVersionId is { } result && session.Robot.AssignedMapVersionId == result);
}

/// <summary>
/// The session's StartMapping or StopMapping as the robot answered it. <see cref="Status"/> is RobotCommands.State
/// (PENDING, DELIVERED, ACCEPTED, ARRIVED, FAILED, CANCELLED, REJECTED, EXPIRED, UNKNOWN, RECONCILED); ARRIVED is success.
/// <see cref="FailureReason"/> is RobotCommands.ReasonCode, <see cref="UpdatedAt"/> its newest timestamp.
/// </summary>
public sealed record MappingCommandStatusView(Guid Id, string Status, string? FailureReason, DateTimeOffset UpdatedAt)
{
    public static MappingCommandStatusView? Of(IReadOnlyList<RobotCommand> commands, Guid? commandId) =>
        commandId is { } id && commands.FirstOrDefault(c => c.Id == id) is { } command
            ? new(command.Id, command.State, command.ReasonCode,
                new[] { command.IssuedAt, command.DeliveredAt, command.AcceptedAt, command.CompletedAt, command.ResolvedAt }
                    .Where(at => at is not null).Max(at => at!.Value))
            : null;
}

/// <summary>
/// Where to draw the robot on the preview PNG: <see cref="Width"/>×<see cref="Height"/> pixels; the grid fields are null when
/// the bridge did not send them. A map point (x, y) is pixel ((x − OriginX) / Resolution / CellsPerPixel,
/// Height − (y − OriginY) / Resolution / CellsPerPixel), the PNG's top row being the top of the map.
/// </summary>
public sealed record MappingPreviewImageView(int Width, int Height, DateTimeOffset CapturedAt, int? GridWidth, int? GridHeight,
    double? OriginX, double? OriginY, int? CellsPerPixel)
{
    public static MappingPreviewImageView Of(MappingPreviewFrame frame) => new(frame.Width, frame.Height, frame.CapturedAt,
        frame.Grid?.Width, frame.Grid?.Height, frame.Grid?.OriginX, frame.Grid?.OriginY, frame.Grid?.CellsPerPixel);
}

/// <summary>The robot list's line for a robot that is scanning.</summary>
public sealed record ActiveMappingSessionView(Guid Id, string AreaKey, string AreaName, string State, DateTimeOffset StartedAt,
    DateTimeOffset? FirstPreviewAt);
