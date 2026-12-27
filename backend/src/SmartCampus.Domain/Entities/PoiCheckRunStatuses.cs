namespace SmartCampus.Domain.Entities;

public static class PoiCheckRunStatuses
{
    public const string Queued = "Queued";
    public const string Running = "Running";
    public const string Arrived = "Arrived";
    public const string Deviated = "Deviated";
    public const string Failed = "Failed";
    public const string TimedOut = "TimedOut";
    public const string Cancelled = "Cancelled";

    public static bool IsOpen(string status) => status is Queued or Running;
}
