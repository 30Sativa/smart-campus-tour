using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfPoiImportRepository(ApplicationDbContext dbContext) : IPoiImportRepository
{
    public async Task<IReadOnlyList<PoiImportReceipt>> ListImportRequestReceiptsAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        await dbContext.PoiImportReceipts.AsNoTracking()
            .Where(receipt => receipt.ImportedByUserId == actorUserId && receipt.RequestId == requestId)
            .OrderBy(receipt => receipt.FileName).ThenBy(receipt => receipt.Id).ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiImportReceipt>> ListAppliedImportReceiptsAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
        await dbContext.PoiImportReceipts.AsNoTracking()
            .Where(receipt => receipt.MapVersionId == mapVersionId && receipt.Action != PoiImportActions.NoChange)
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiProposal>> ListProposalsBySourceAsync(string areaKey, IReadOnlyCollection<string> sourcePoiIds, CancellationToken cancellationToken) =>
        await dbContext.PoiProposals.AsNoTracking()
            .Where(proposal => proposal.SourceAreaKey == areaKey && sourcePoiIds.Contains(proposal.SourcePoiId!))
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyDictionary<Guid, string>> ListCurrentCameraPresetsAsync(IReadOnlyCollection<Guid> proposalIds, CancellationToken cancellationToken) =>
        await dbContext.PoiProposals.AsNoTracking()
            .Where(proposal => proposalIds.Contains(proposal.Id))
            .Join(dbContext.PoiProposalRevisions,
                proposal => new { ProposalId = proposal.Id, RevisionNumber = proposal.CurrentRevision },
                revision => new { revision.ProposalId, revision.RevisionNumber },
                (proposal, revision) => new { proposal.Id, revision.CameraPreset })
            .ToDictionaryAsync(row => row.Id, row => row.CameraPreset, cancellationToken);

    public void Add(PoiImportReceipt receipt) => dbContext.PoiImportReceipts.Add(receipt);
}
