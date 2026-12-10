using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfPoiVerificationRepository(ApplicationDbContext dbContext) : IPoiVerificationRepository
{
    public Task<PoiVerificationRecord?> FindVerificationRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.PoiVerificationRecords.Include(verification => verification.Robot)
            .Include(verification => verification.ProposalRevision).ThenInclude(revision => revision.MapVersion)
                .ThenInclude(map => map.AreaKeyNavigation)
            .SingleOrDefaultAsync(verification => verification.CheckedByUserId == actorUserId && verification.RequestId == requestId, cancellationToken);

    public Task<PoiVerificationRecord?> FindVerificationAsync(Guid revisionId, CancellationToken cancellationToken) =>
        dbContext.PoiVerificationRecords.AsNoTracking().Include(verification => verification.ProposalRevision)
            .SingleOrDefaultAsync(verification => verification.ProposalRevisionId == revisionId, cancellationToken);

    public Task<PoiVerificationRecord?> FindLatestVerificationByFingerprintAsync(Guid proposalId, byte[] fingerprint, CancellationToken cancellationToken) =>
        dbContext.PoiVerificationRecords.AsNoTracking()
            .Where(verification => verification.ProposalRevision.ProposalId == proposalId &&
                                   verification.NavigationFingerprint == fingerprint)
            .OrderByDescending(verification => verification.ProposalRevision.RevisionNumber)
            .ThenByDescending(verification => verification.CheckedAt).ThenByDescending(verification => verification.Id)
            .FirstOrDefaultAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiVerificationRecord>> ListVerificationRecordsAsync(IReadOnlyCollection<Guid> proposalIds, CancellationToken cancellationToken) =>
        await dbContext.PoiVerificationRecords.AsNoTracking().Include(verification => verification.ProposalRevision)
            .ThenInclude(revision => revision.MapVersion).Include(verification => verification.Robot)
            .Where(verification => proposalIds.Contains(verification.ProposalRevision.ProposalId))
            .OrderBy(verification => verification.CheckedAt).ThenBy(verification => verification.Id).ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiProposalRevision>> ListSubmittedVerificationQueueAsync(Guid? mapVersionId, CancellationToken cancellationToken) =>
        await BuildSubmittedVerificationQueueQuery(dbContext, mapVersionId).ToArrayAsync(cancellationToken);

    public void Add(PoiVerificationRecord verification) => dbContext.PoiVerificationRecords.Add(verification);

    public void AddAuditLog(AuditLog auditLog) => dbContext.AuditLogs.Add(auditLog);

    internal static IQueryable<PoiProposalRevision> BuildSubmittedVerificationQueueQuery(
        ApplicationDbContext dbContext,
        Guid? mapVersionId)
    {
        var query = dbContext.PoiProposalRevisions.AsNoTracking()
            .Include(revision => revision.Proposal)
            .Include(revision => revision.MapVersion).ThenInclude(map => map.AreaKeyNavigation)
            .Include(revision => revision.PoiProposalSubmission)
            .Where(revision => revision.RevisionNumber == revision.Proposal.CurrentRevision &&
                               revision.Proposal.DiscardedAt == null &&
                               revision.Proposal.RetiredAt == null &&
                               dbContext.PoiProposalSubmissions.Any(submission => submission.ProposalRevisionId == revision.Id) &&
                               !dbContext.PoiVerificationRecords.Any(verification => verification.ProposalRevisionId == revision.Id) &&
                               !dbContext.PoiVerificationRecords
                                   .Where(verification => verification.ProposalRevision.ProposalId == revision.ProposalId &&
                                                          verification.NavigationFingerprint == revision.NavigationFingerprint)
                                   .OrderByDescending(verification => verification.ProposalRevision.RevisionNumber)
                                   .Select(verification => verification.ResultCode)
                                   .Take(1)
                                   .Contains("PASS"));
        if (mapVersionId.HasValue) query = query.Where(revision => revision.MapVersionId == mapVersionId.Value);
        return query.OrderBy(revision => revision.CreatedAt).ThenBy(revision => revision.ProposalId).Take(100);
    }
}
