using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>One mapping session for the Technical Staff screens (ADR-0092).</summary>
public sealed record MappingSessionView(
    Guid Id, Guid RobotId, string RobotCode, string? RobotDisplayName, string AreaKey, string AreaName, string State,
    string? EndReason, string? EndNote, DateTimeOffset StartedAt, Guid StartedByUserId, string? StartedByName,
    DateTimeOffset? EndedAt, DateTimeOffset? FirstPreviewAt, DateTimeOffset? LastPreviewAt, Guid? ResultMapVersionId, int? ResultVersionNumber,
    bool RobotMapRunning, string RowVersion)
{
    public static MappingSessionView From(MappingSession session, IReadOnlyList<RobotCommand> commands, DateTimeOffset? lastPreviewAt) => new(
        session.Id, session.RobotId, session.Robot.RobotCode, session.Robot.DisplayName, session.AreaKey,
        session.AreaKeyNavigation.DisplayName, session.State, session.EndReason, session.EndNote, session.StartedAt,
        session.StartedByUserId, session.StartedByUser?.FullName, session.EndedAt, session.FirstPreviewAt, lastPreviewAt ?? session.LastPreviewAt,
        session.ResultMapVersionId, session.ResultMapVersion?.VersionNumber, MappingSessionLifecycle.RobotMapRunning(session, commands),
        Convert.ToBase64String(session.RowVersion ?? []));
}

/// <summary>The robot list's line for a robot that is scanning.</summary>
public sealed record ActiveMappingSessionView(Guid Id, string AreaKey, string AreaName, string State, DateTimeOffset StartedAt,
    DateTimeOffset? FirstPreviewAt);
