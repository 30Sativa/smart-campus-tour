namespace SmartCampus.Application.Features.MapPoi.Models;

public sealed record PoiHistoryView(Guid ProposalId, IReadOnlyList<PoiRevisionView> Revisions,
    IReadOnlyList<PoiVerificationView> VerificationRecords);
