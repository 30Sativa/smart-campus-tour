using SmartCampus.Application.Common.Abstractions.MapPoi;

namespace SmartCampus.UnitTests.Support;

/// <summary>What the Technical consoles were told about navigation and POI check runs.</summary>
internal sealed class RecordingNavNotifier : ITechnicalNavAndPoiCheckNotifier
{
    public List<(Guid RobotId, bool NavActive, string? OpenNavCommandKind)> NavUpdates { get; } = [];
    public List<(Guid RunId, string Status, string? Result)> RunUpdates { get; } = [];
    public void RobotNavUpdated(Guid robotId, bool navActive, string? openNavCommandKind) => NavUpdates.Add((robotId, navActive, openNavCommandKind));
    public void PoiCheckRunUpdated(Guid runId, Guid poiRevisionId, Guid proposalId, string status, string? result) => RunUpdates.Add((runId, status, result));
}
