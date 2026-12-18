using System;
using System.Collections.Generic;

namespace SmartCampus.Domain.Entities;

public partial class RouteRobotTestRun
{
    public Guid Id { get; set; }

    public Guid RouteRevisionId { get; set; }

    public Guid MapVersionId { get; set; }

    public Guid RobotId { get; set; }

    public Guid StartedByUserId { get; set; }

    public DateTimeOffset StartedAt { get; set; }

    public string Status { get; set; } = null!;

    public int CurrentLegIndex { get; set; }

    public string? FailureCode { get; set; }

    public string? FailureMessage { get; set; }

    public string? AbortReason { get; set; }

    public DateTimeOffset? FinishedAt { get; set; }

    public Guid? RouteTestRunId { get; set; }

    public virtual MapVersion MapVersion { get; set; } = null!;

    public virtual Robot Robot { get; set; } = null!;

    public virtual ICollection<RobotLegEvidence> RobotLegEvidences { get; set; } = new List<RobotLegEvidence>();

    public virtual RouteRevision RouteRevision { get; set; } = null!;

    public virtual ICollection<RouteRobotTestLeg> RouteRobotTestLegs { get; set; } = new List<RouteRobotTestLeg>();

    public virtual RouteTestRun? RouteTestRun { get; set; }

    public virtual User StartedByUser { get; set; } = null!;
}
