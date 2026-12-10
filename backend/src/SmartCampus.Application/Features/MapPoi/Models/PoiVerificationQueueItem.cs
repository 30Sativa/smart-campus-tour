using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiVerificationQueueItem(Guid ProposalId, int CurrentRevision, string RowVersion,
    PoiRevisionView Revision, string? SourcePoiId = null)
{
    public string NavigationStatus => Revision.NavigationStatus;
    public Guid? VerificationSourceRevisionId => Revision.VerificationSourceRevisionId;
}
