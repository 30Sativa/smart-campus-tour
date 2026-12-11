using System;
using System.Collections.Generic;

namespace SmartCampus.Domain.Entities;

public partial class Tour
{
    public Guid Id { get; set; }

    public string Name { get; set; } = null!;

    public string? Description { get; set; }

    public Guid RouteId { get; set; }

    public Guid ActiveRouteId { get; set; }

    public DateTimeOffset ScheduledStartAt { get; set; }

    public string State { get; set; } = null!;

    public Guid? AssignedRobotId { get; set; }

    public string? OperationalStatus { get; set; }

    public string? AssistanceReason { get; set; }

    public string? CurrentStep { get; set; }

    public Guid? CurrentLegId { get; set; }

    public string? CurrentLegKind { get; set; }

    public Guid? CurrentRouteStopId { get; set; }

    public Guid? LastArrivedRouteStopId { get; set; }

    public Guid? CurrentStopVisitId { get; set; }

    public DateTimeOffset? StopVisitClosedAt { get; set; }

    public Guid? CurrentHeadCommandId { get; set; }

    public bool IsHeld { get; set; }

    public DateTimeOffset? DwellDeadlineAt { get; set; }

    public string? FallbackVideoUrl { get; set; }

    public DateTimeOffset? StartedAt { get; set; }

    public DateTimeOffset? EndedAt { get; set; }

    public string? EndReason { get; set; }

    public Guid CreatedByUserId { get; set; }

    public DateTimeOffset CreatedAt { get; set; }

    public DateTimeOffset? UpdatedAt { get; set; }

    public byte[] RowVersion { get; set; } = null!;

    public Guid? RouteRevisionId { get; set; }

    public Guid? OperatorUserId { get; set; }

    public Guid? CurrentRevisionStopId { get; set; }

    public Guid? LastArrivedRevisionStopId { get; set; }

    public int Capacity { get; set; }

    public bool IsShortNotice { get; set; }

    public virtual Route ActiveRoute { get; set; } = null!;

    public virtual Robot? AssignedRobot { get; set; }

    public virtual ICollection<AuditLog> AuditLogs { get; set; } = new List<AuditLog>();

    public virtual ICollection<BranchRequest> BranchRequests { get; set; } = new List<BranchRequest>();

    public virtual User CreatedByUser { get; set; } = null!;

    public virtual User? OperatorUser { get; set; }

    public virtual RouteRevision? RouteRevision { get; set; }

    public virtual RouteRevisionStop? CurrentRevisionStop { get; set; }

    public virtual RouteRevisionStop? LastArrivedRevisionStop { get; set; }

    public virtual ICollection<RobotLegEvidence> RobotLegEvidences { get; set; } = new List<RobotLegEvidence>();

    public virtual ICollection<RobotCommand> RobotCommands { get; set; } = new List<RobotCommand>();

    public virtual TourOperatorPresence? TourOperatorPresence { get; set; }

    public virtual ICollection<TourRobotReservation> TourRobotReservations { get; set; } = new List<TourRobotReservation>();

    public virtual RouteStop? CurrentRouteStop { get; set; }

    public virtual ICollection<GroupRegistration> GroupRegistrations { get; set; } = new List<GroupRegistration>();

    public virtual RouteStop? LastArrivedRouteStop { get; set; }

    public virtual Robot? Robot { get; set; }

    public virtual Route Route { get; set; } = null!;

    public virtual ICollection<TourAllowedBranch> TourAllowedBranches { get; set; } = new List<TourAllowedBranch>();

    public virtual ICollection<TourEvent> TourEvents { get; set; } = new List<TourEvent>();

    public virtual ICollection<TourStopLock> TourStopLocks { get; set; } = new List<TourStopLock>();

    public virtual ICollection<TourStopVisit> TourStopVisits { get; set; } = new List<TourStopVisit>();

    public virtual ICollection<TourStopVote> TourStopVotes { get; set; } = new List<TourStopVote>();
}
