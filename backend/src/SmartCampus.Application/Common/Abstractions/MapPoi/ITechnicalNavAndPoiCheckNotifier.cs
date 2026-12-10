namespace SmartCampus.Application.Common.Abstractions.MapPoi;

public interface ITechnicalNavAndPoiCheckNotifier
{
    void RobotNavUpdated(Guid robotId, bool navActive, string? openNavCommandKind);
    void PoiCheckRunUpdated(Guid runId, Guid poiRevisionId, Guid proposalId, string status, string? result);
}
