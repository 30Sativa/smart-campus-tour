namespace SmartCampus.Application.Common.Abstractions.Persistence;

public interface IQuestTourStopReader
{
    /// <summary>Null when no Tour is RUNNING on the active robot with this code.</summary>
    Task<QuestTourStopFacts?> GetRunningAsync(string robotCode, CancellationToken cancellationToken);
}
