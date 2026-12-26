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
