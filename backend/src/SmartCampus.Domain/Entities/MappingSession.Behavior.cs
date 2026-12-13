namespace SmartCampus.Domain.Entities;

public partial class MappingSession
{
    public static MappingSession Start(Guid robotId, string areaKey, Guid startedByUserId, Guid requestId, DateTimeOffset at,
        bool reassignRobotAfterSave = false, Guid? replacedMapVersionId = null) => new()
    {
        Id = Guid.NewGuid(), RobotId = robotId, AreaKey = areaKey, StartedByUserId = startedByUserId, RequestId = requestId,
        StartedAt = at, State = MappingSessionStates.Running,
        ReassignRobotAfterSave = reassignRobotAfterSave, ReplacedMapVersionId = replacedMapVersionId
    };

    public bool IsActive => MappingSessionStates.IsActive(State);

    /// <summary>Kết thúc: the save-first StopMapping is queued; the session waits for the package.</summary>
    public void BeginSaving(Guid stopCommandId)
    {
        if (State != MappingSessionStates.Running)
            throw new InvalidOperationException($"A {State} mapping session cannot begin saving.");
        StopCommandId = stopCommandId;
        State = MappingSessionStates.Saving;
    }

    public void Complete(Guid mapVersionId, DateTimeOffset at)
    {
        if (State != MappingSessionStates.Saving)
            throw new InvalidOperationException($"A {State} mapping session cannot complete.");
        ResultMapVersionId = mapVersionId;
        EndedAt = at < StartedAt ? StartedAt : at;
        State = MappingSessionStates.Completed;
    }

    /// <summary>Cancelled or failed: no map version. <paramref name="note"/> is the Technical Staff reason of a Hủy.</summary>
    public void Close(string state, string reason, string? note, DateTimeOffset at)
    {
        if (state is not (MappingSessionStates.Cancelled or MappingSessionStates.Failed))
            throw new ArgumentOutOfRangeException(nameof(state), state, "Close only cancels or fails a mapping session.");
        if (!IsActive)
            throw new InvalidOperationException($"A {State} mapping session is already closed.");
        State = state;
        EndReason = reason;
        EndNote = note;
        EndedAt = at < StartedAt ? StartedAt : at;
    }
}
