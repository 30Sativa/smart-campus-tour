using SmartCampus.Application.Common.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Application.Features.MapPoi;

public sealed record PoiHistoryView(Guid ProposalId, IReadOnlyList<PoiRevisionView> Revisions,
    IReadOnlyList<PoiVerificationView> VerificationRecords);
