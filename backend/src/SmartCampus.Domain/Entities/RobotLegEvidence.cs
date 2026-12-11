using System;
using System.Collections.Generic;

namespace SmartCampus.Domain.Entities;

public partial class RobotLegEvidence
{
    public Guid Id { get; set; }

    public Guid MapVersionId { get; set; }

    public string FromNode { get; set; } = null!;

    public string ToNode { get; set; } = null!;

    public Guid? TourId { get; set; }

    public Guid? RouteRobotTestRunId { get; set; }

    public Guid RobotCommandId { get; set; }

    public DateTimeOffset ArrivedAt { get; set; }

    public double DistanceErrorM { get; set; }

    public bool Within { get; set; }

    public virtual MapVersion MapVersion { get; set; } = null!;

    public virtual RobotCommand RobotCommand { get; set; } = null!;

    public virtual RouteRobotTestRun? RouteRobotTestRun { get; set; }

    public virtual Tour? Tour { get; set; }
}
