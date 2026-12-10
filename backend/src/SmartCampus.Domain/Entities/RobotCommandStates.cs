namespace SmartCampus.Domain.Entities;

/// <summary>Stored values of <see cref="RobotCommand.State"/> (ADR-0042 §3).</summary>
public static class RobotCommandStates
{
    public const string Pending = "PENDING";
    public const string Delivered = "DELIVERED";
    public const string Accepted = "ACCEPTED";
    public const string Arrived = "ARRIVED";
    public const string Failed = "FAILED";
    public const string Cancelled = "CANCELLED";
    public const string Rejected = "REJECTED";
    public const string Expired = "EXPIRED";
    public const string Unknown = "UNKNOWN";
    public const string Reconciled = "RECONCILED";
}
