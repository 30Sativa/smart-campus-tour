namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record PoiVerificationQueueItem(Guid ProposalId, int CurrentRevision, string RowVersion,
    PoiRevisionView Revision, string? SourcePoiId = null)
{
    public string NavigationStatus => Revision.NavigationStatus;
    public Guid? VerificationSourceRevisionId => Revision.VerificationSourceRevisionId;
}
