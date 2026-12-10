using System;

namespace SmartCampus.Domain.Entities;

public partial class PoiCheckRun
{
    public Guid Id { get; set; }

    public Guid PoiRevisionId { get; set; }

    public Guid ProposalId { get; set; }

    public Guid MapVersionId { get; set; }

    public Guid PhysicalRobotId { get; set; }

    public Guid RobotCommandId { get; set; }

    public Guid StartedByUserId { get; set; }

    public DateTimeOffset StartedAt { get; set; }

    public string Status { get; set; } = null!;

    public double? ArrivedX { get; set; }

    public double? ArrivedY { get; set; }

    public double? ArrivedYawDeg { get; set; }

    public double? DistanceErrorM { get; set; }

    public double? YawErrorDeg { get; set; }

    public string? FailureCode { get; set; }

    public string? FailureMessage { get; set; }

    public DateTimeOffset? CameraConfirmedAt { get; set; }

    public Guid? CameraConfirmedByUserId { get; set; }

    public string? CameraNote { get; set; }

    public string? Result { get; set; }

    public DateTimeOffset? FinishedAt { get; set; }

    public string? PhotoRef { get; set; }

    public virtual User? CameraConfirmedByUser { get; set; }

    public virtual MapVersion MapVersion { get; set; } = null!;

    public virtual Robot PhysicalRobot { get; set; } = null!;

    public virtual PoiProposalRevision PoiRevision { get; set; } = null!;

    public virtual PoiProposal Proposal { get; set; } = null!;

    public virtual RobotCommand RobotCommand { get; set; } = null!;

    public virtual User StartedByUser { get; set; } = null!;
}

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

public static class PoiCheckRunResults
{
    public const string Pass = "PASS";
    public const string Fail = "FAIL";
}
