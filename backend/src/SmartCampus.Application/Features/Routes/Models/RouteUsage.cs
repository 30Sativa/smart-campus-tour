namespace SmartCampus.Application.Features.Routes.Models;

public sealed record RouteUsage(bool HasReferences, bool HasReadyOrRunningTours)
{
    public bool CanEditConfiguration => !HasReferences;
    public bool CanEditMetadataAndAvailability => !HasReadyOrRunningTours;
    public bool CanDelete => !HasReferences;
}
