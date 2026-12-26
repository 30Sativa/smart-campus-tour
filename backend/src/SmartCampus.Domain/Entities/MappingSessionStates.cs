namespace SmartCampus.Domain.Entities;

/// <summary>Stored values of <see cref="MappingSession.State"/> and its end reasons (ADR-0092).</summary>
public static class MappingSessionStates
{
    public const string Running = "RUNNING";
    public const string Saving = "SAVING";
    public const string Completed = "COMPLETED";
    public const string Cancelled = "CANCELLED";
    public const string Failed = "FAILED";

    public static bool IsActive(string state) => state is Running or Saving;
}
