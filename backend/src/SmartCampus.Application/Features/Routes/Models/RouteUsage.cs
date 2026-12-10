using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.Routes;

public sealed record RouteUsage(bool HasReferences, bool HasReadyOrRunningTours)
{
    public bool CanEditConfiguration => !HasReferences;
    public bool CanEditMetadataAndAvailability => !HasReadyOrRunningTours;
    public bool CanDelete => !HasReferences;
}
