using SmartCampus.Application.Features.FleetCommands;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Mapping;

/// <summary>
/// A session is due when its robot gave no sign (a preview frame, or the issue of its pending step) for
/// Mapping:AbandonAfterMinutes — ROBOT_LOST — or when StopMapping ARRIVED but no package came within LegResultTimeout —
/// UPLOAD_MISSING. A delivered step that never answers closes by its own command timeout (START_TIMEOUT/STOP_TIMEOUT).
/// </summary>
public static class MappingSessionSweep
{
    public static string? DueReason(MappingSession session, IReadOnlyList<RobotCommand> commands, DateTimeOffset? lastPreview,
        DateTimeOffset now, MappingSettings mapping, FleetCommandSettings fleet)
    {
        if (!session.IsActive) return null;
        var pendingStep = commands.FirstOrDefault(c => c.IsOpen && c.State == RobotCommandStates.Pending);
        var lastSign = new[] { session.StartedAt, session.LastPreviewAt ?? DateTimeOffset.MinValue, lastPreview ?? DateTimeOffset.MinValue,
            pendingStep?.IssuedAt ?? DateTimeOffset.MinValue }.Max();
        if (session.State == MappingSessionStates.Saving)
        {
            var stop = commands.FirstOrDefault(c => c.Id == session.StopCommandId);
            if (stop is { State: RobotCommandStates.Arrived, CompletedAt: { } doneAt } && now - doneAt > fleet.LegResultTimeout)
                return MappingEndReasons.UploadMissing;
            if (stop is not { State: RobotCommandStates.Pending }) return null; // Delivered: its own timeout applies.
        }
        else if (commands.Any(c => c.IsOpen && c.State is RobotCommandStates.Delivered or RobotCommandStates.Accepted))
        {
            return null;
        }
        return now - lastSign > mapping.AbandonAfter ? MappingEndReasons.RobotLost : null;
    }
}
