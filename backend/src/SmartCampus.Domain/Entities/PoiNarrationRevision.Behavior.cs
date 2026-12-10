namespace SmartCampus.Domain.Entities;

public partial class PoiNarrationRevision
{
    public bool IsDraft => State == "DRAFT";

    public bool IsApproved => State == "APPROVED";

    public bool IsSuperseded => State == "SUPERSEDED";

    public bool IsDiscarded => State == "DISCARDED";

    public bool WasLastEditedBy(Guid userId) => LastEditedByUserId == userId;
}
