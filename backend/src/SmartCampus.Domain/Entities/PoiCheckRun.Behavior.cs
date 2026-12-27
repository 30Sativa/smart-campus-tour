namespace SmartCampus.Domain.Entities;

public partial class PoiCheckRun
{
    public bool IsOpen => PoiCheckRunStatuses.IsOpen(Status);

    /// <summary>The robot took the command.</summary>
    public void Begin() => Status = PoiCheckRunStatuses.Running;

    /// <summary>Where the robot says it stopped, and how far that is from the POI when it could be measured.</summary>
    public void Measure(double? x, double? y, double? yawDeg, double? distanceErrorM, double? yawErrorDeg)
    {
        ArrivedX = x;
        ArrivedY = y;
        ArrivedYawDeg = yawDeg;
        DistanceErrorM = distanceErrorM;
        YawErrorDeg = yawErrorDeg;
    }

    /// <summary>Within the threshold: the run has no result until the person beside the robot confirms it.</summary>
    public void Arrive() => Status = PoiCheckRunStatuses.Arrived;

    /// <summary>Every end without an on-site confirmation is a FAIL.</summary>
    public void Fail(string status, string code, string? message, DateTimeOffset at)
    {
        Status = status;
        Result = PoiCheckRunResults.Fail;
        FailureCode = code;
        FailureMessage = message;
        FinishedAt = at;
    }
}
