using System;
using System.Collections.Generic;

namespace SmartCampus.Domain.Entities;

public partial class RouteRobotTestLeg
{
    public Guid Id { get; set; }

    public Guid RunId { get; set; }

    public int LegIndex { get; set; }

    public string FromNode { get; set; } = null!;

    public string ToNode { get; set; } = null!;

    public decimal TargetX { get; set; }

    public decimal TargetY { get; set; }

    public decimal TargetYaw { get; set; }

    public Guid? RobotCommandId { get; set; }

    public string Status { get; set; } = null!;

    public double? ArrivedX { get; set; }

    public double? ArrivedY { get; set; }

    public double? DistanceErrorM { get; set; }

    public string? FailureCode { get; set; }

    public DateTimeOffset? StartedAt { get; set; }

    public DateTimeOffset? FinishedAt { get; set; }

    public virtual RobotCommand? RobotCommand { get; set; }

    public virtual RouteRobotTestRun Run { get; set; } = null!;
}
