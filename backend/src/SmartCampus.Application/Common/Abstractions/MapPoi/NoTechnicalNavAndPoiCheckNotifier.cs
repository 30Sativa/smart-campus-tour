namespace SmartCampus.Application.Common.Abstractions.MapPoi;

/// <summary>The default when no realtime channel is hosted (tests, tools): nothing is told.</summary>
public sealed class NoTechnicalNavAndPoiCheckNotifier : ITechnicalNavAndPoiCheckNotifier
{
    public void RobotNavUpdated(Guid robotId, bool navActive, string? openNavCommandKind) { }
    public void PoiCheckRunUpdated(Guid runId, Guid poiRevisionId, Guid proposalId, string status, string? result) { }
}
