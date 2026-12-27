using SmartCampus.Application.Common.Abstractions.MapPoi;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi.PoiCheckRuns;

/// <summary>What every state change of a POI check run leaves behind: one audit row and one event for the Technical consoles.</summary>
public sealed class PoiCheckRunJournal(IPoiCheckRunRepository runs, ITechnicalNavAndPoiCheckNotifier notifier)
{
    /// <summary>Records the state the run has just moved to; <paramref name="actorUserId"/> is null when the robot or the clock moved it.</summary>
    public void Record(PoiCheckRun run, DateTimeOffset at, Guid? actorUserId = null)
    {
        runs.AddAuditLog(new AuditLog
        {
            ActorUserId = actorUserId, RobotId = run.PhysicalRobotId, Action = Action(run.Status),
            EntityType = "PoiCheckRun", EntityId = run.Id.ToString("D"),
            ResultCode = run.Status == PoiCheckRunStatuses.Running ? "DELIVERED" : run.FailureCode ?? run.Status, OccurredAt = at
        });
        Notify(run);
    }

    public void Notify(PoiCheckRun run) => notifier.PoiCheckRunUpdated(run.Id, run.PoiRevisionId, run.ProposalId, run.Status, run.Result);

    private static string Action(string status) => status switch
    {
        PoiCheckRunStatuses.Running => "POI_CHECK_RUN_RUNNING",
        PoiCheckRunStatuses.Arrived => "POI_CHECK_RUN_ARRIVED",
        PoiCheckRunStatuses.Deviated => "POI_CHECK_RUN_DEVIATED",
        PoiCheckRunStatuses.Failed => "POI_CHECK_RUN_FAILED",
        PoiCheckRunStatuses.TimedOut => "POI_CHECK_RUN_TIMED_OUT",
        PoiCheckRunStatuses.Cancelled => "POI_CHECK_RUN_CANCELLED",
        _ => throw new ArgumentOutOfRangeException(nameof(status), status, "A POI check run state without an audit action.")
    };
}
