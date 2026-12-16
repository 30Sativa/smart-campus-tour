namespace SmartCampus.Domain.Entities;

/// <summary>
/// ADR-0102: Technical Staff returned a submitted route revision to Staff with a reason. Insert-only; at most one per
/// revision. The revision then reads RETURNED: it cannot be test-run or take a Tour, and Staff saves a new revision.
/// </summary>
public partial class RouteRevisionReturn
{
    public Guid Id { get; set; }

    public Guid RouteRevisionId { get; set; }

    public Guid ReturnedByUserId { get; set; }

    public DateTimeOffset ReturnedAt { get; set; }

    public string ReturnReason { get; set; } = null!;

    public virtual RouteRevision RouteRevision { get; set; } = null!;

    public virtual User ReturnedByUser { get; set; } = null!;
}
