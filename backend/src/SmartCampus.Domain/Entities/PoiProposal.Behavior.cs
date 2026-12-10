namespace SmartCampus.Domain.Entities;

public partial class PoiProposal
{
    public bool IsDiscarded => DiscardedAt is not null;

    public bool IsRetired => RetiredAt is not null;

    public bool IsWritable => !IsDiscarded && !IsRetired;

    /// <summary>
    /// ADR-0051 amended by ADR-0062: a proposal may be discarded when no revision of it is a stop of any route revision.
    /// </summary>
    public bool CanDiscard(bool usedInRoute) => IsWritable && !usedInRoute;

    /// <summary>Retiring applies to a POI that once passed and cannot be discarded because a route references it (ADR-0062).</summary>
    public bool CanRetire(bool hasPass, bool usedInRoute) => hasPass && IsWritable && !CanDiscard(usedInRoute);

    public bool CanReactivate => !IsDiscarded && IsRetired;
}
