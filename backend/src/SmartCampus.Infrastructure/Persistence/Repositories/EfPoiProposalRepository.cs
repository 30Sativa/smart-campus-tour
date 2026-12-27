using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Features.MapPoi.Commands.DeletePoiProposal;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Tours.Scheduling;
using SmartCampus.Domain.Entities;

namespace SmartCampus.Infrastructure.Persistence.Repositories;

public sealed class EfPoiProposalRepository(ApplicationDbContext dbContext) : IPoiProposalRepository
{
    public Task<PoiProposal?> LockProposalAsync(Guid proposalId, CancellationToken cancellationToken) =>
        dbContext.PoiProposals
            .FromSqlInterpolated($"SELECT * FROM dbo.PoiProposals WITH (UPDLOCK, HOLDLOCK, ROWLOCK) WHERE Id = {proposalId}")
            .SingleOrDefaultAsync(cancellationToken);

    public Task<string?> FindUserFullNameAsync(Guid userId, CancellationToken cancellationToken) =>
        dbContext.Users.AsNoTracking().Where(user => user.Id == userId).Select(user => user.FullName).SingleOrDefaultAsync(cancellationToken);

    public Task<PoiProposal?> FindProposalAsync(Guid proposalId, CancellationToken cancellationToken) =>
        dbContext.PoiProposals.AsNoTracking().SingleOrDefaultAsync(proposal => proposal.Id == proposalId, cancellationToken);

    public Task<PoiProposal?> FindProposalCreateRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.PoiProposals.Include(proposal => proposal.PoiProposalRevisions)
            .ThenInclude(revision => revision.MapVersion).ThenInclude(map => map.AreaKeyNavigation)
            .SingleOrDefaultAsync(proposal => proposal.CreatedByUserId == actorUserId && proposal.CreateRequestId == requestId, cancellationToken);

    public Task<PoiProposalRevision?> FindRevisionRequestAsync(Guid proposalId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.PoiProposalRevisions.AsNoTracking().Include(revision => revision.MapVersion).ThenInclude(map => map.AreaKeyNavigation)
            .SingleOrDefaultAsync(revision => revision.ProposalId == proposalId && revision.RequestId == requestId, cancellationToken);

    public Task<PoiProposalRevision?> FindCurrentRevisionAsync(Guid proposalId, CancellationToken cancellationToken) =>
        dbContext.PoiProposals.AsNoTracking().Where(proposal => proposal.Id == proposalId)
            .Join(dbContext.PoiProposalRevisions.AsNoTracking(), proposal => new { proposal.Id, proposal.CurrentRevision },
                revision => new { Id = revision.ProposalId, CurrentRevision = revision.RevisionNumber },
                (_, revision) => revision)
            .Include(revision => revision.MapVersion).ThenInclude(map => map.AreaKeyNavigation)
            .SingleOrDefaultAsync(cancellationToken);

    public Task<PoiProposalRevision?> FindRevisionAsync(Guid proposalId, int revisionNumber, CancellationToken cancellationToken) =>
        dbContext.PoiProposalRevisions.AsNoTracking().Include(revision => revision.MapVersion).ThenInclude(map => map.AreaKeyNavigation)
            .SingleOrDefaultAsync(revision => revision.ProposalId == proposalId && revision.RevisionNumber == revisionNumber, cancellationToken);

    public Task<PoiProposalSubmission?> FindSubmissionRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.PoiProposalSubmissions.SingleOrDefaultAsync(submission => submission.SubmittedByUserId == actorUserId && submission.RequestId == requestId, cancellationToken);

    public Task<PoiProposalSubmission?> FindSubmissionAsync(Guid revisionId, CancellationToken cancellationToken) =>
        dbContext.PoiProposalSubmissions.AsNoTracking().SingleOrDefaultAsync(submission => submission.ProposalRevisionId == revisionId, cancellationToken);

    public async Task<IReadOnlyList<PoiProposalRevision>> ListRevisionsAsync(Guid proposalId, CancellationToken cancellationToken) =>
        await dbContext.PoiProposalRevisions.AsNoTracking().Include(revision => revision.MapVersion).ThenInclude(map => map.AreaKeyNavigation)
            .Include(revision => revision.PoiProposalSubmission)
            .Where(revision => revision.ProposalId == proposalId)
            .OrderBy(revision => revision.RevisionNumber).ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiProposal>> ListProposalsAsync(Guid? mapVersionId, CancellationToken cancellationToken)
    {
        // Discarded proposals (ADR-0051) stay readable by id and history, but leave every working list.
        var query = dbContext.PoiProposals.AsNoTracking().Where(proposal => proposal.DiscardedAt == null);
        if (mapVersionId.HasValue)
            query = query.Where(proposal => dbContext.PoiProposalRevisions.Any(revision =>
                revision.ProposalId == proposal.Id && revision.RevisionNumber == proposal.CurrentRevision &&
                revision.MapVersionId == mapVersionId.Value));
        return await query.OrderByDescending(proposal => proposal.UpdatedAt ?? proposal.CreatedAt)
            .ThenBy(proposal => proposal.Id).Take(100).ToArrayAsync(cancellationToken);
    }

    public async Task<IReadOnlyList<PoiPosition>> ListActivePoiPositionsAsync(Guid mapVersionId,
        CancellationToken cancellationToken) =>
        await (from proposal in dbContext.PoiProposals.AsNoTracking()
               join revision in dbContext.PoiProposalRevisions.AsNoTracking()
                   on new { ProposalId = proposal.Id, Number = proposal.CurrentRevision }
                   equals new { revision.ProposalId, Number = revision.RevisionNumber }
               where proposal.DiscardedAt == null && proposal.RetiredAt == null && revision.MapVersionId == mapVersionId
               orderby proposal.Id
               select new PoiPosition(proposal.Id, revision.Name, revision.X, revision.Y))
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlySet<Guid>> ListProposalsUsedInRoutesAsync(IReadOnlyCollection<Guid> proposalIds,
        CancellationToken cancellationToken) =>
        proposalIds.Count == 0 ? new HashSet<Guid>() : (await dbContext.RouteRevisionStops.AsNoTracking()
            .Where(stop => proposalIds.Contains(stop.PoiProposalRevision.ProposalId))
            .Select(stop => stop.PoiProposalRevision.ProposalId).Distinct().ToArrayAsync(cancellationToken)).ToHashSet();

    public async Task<IReadOnlyList<PoiRouteUse>> ListRoutesUsingProposalsAsync(IReadOnlyCollection<Guid> proposalIds,
        CancellationToken cancellationToken)
    {
        if (proposalIds.Count == 0) return [];
        var uses = await dbContext.RouteRevisionStops.AsNoTracking()
            .Where(stop => proposalIds.Contains(stop.PoiProposalRevision.ProposalId))
            .Select(stop => new { stop.PoiProposalRevision.ProposalId, stop.RouteRevision.RouteId })
            .Distinct().ToArrayAsync(cancellationToken);
        if (uses.Length == 0) return [];
        var routeIds = uses.Select(use => use.RouteId).Distinct().ToArray();
        // A route is named by its newest revision, as its pages name it.
        var names = (await dbContext.RouteRevisions.AsNoTracking().Where(revision => routeIds.Contains(revision.RouteId))
                .Select(revision => new { revision.RouteId, revision.RevisionNumber, revision.Name }).ToArrayAsync(cancellationToken))
            .GroupBy(revision => revision.RouteId)
            .ToDictionary(group => group.Key, group => group.MaxBy(revision => revision.RevisionNumber)!.Name);
        return uses.Select(use => new PoiRouteUse(use.ProposalId, use.RouteId, names.GetValueOrDefault(use.RouteId) ?? ""))
            .OrderBy(use => use.RouteName, StringComparer.Ordinal).ToArray();
    }

    public async Task<PoiDeletionCounts> CountProposalDeletionAsync(Guid proposalId, CancellationToken cancellationToken) =>
        new(await dbContext.PoiProposalRevisions.AsNoTracking().CountAsync(revision => revision.ProposalId == proposalId, cancellationToken),
            await dbContext.PoiCheckRuns.AsNoTracking().CountAsync(run => run.ProposalId == proposalId, cancellationToken));

    public async Task DeleteProposalAsync(Guid proposalId, CancellationToken cancellationToken)
    {
        try
        {
            await dbContext.Database.ExecuteSqlInterpolatedAsync($"EXEC dbo.DeletePoiProposal @ProposalId = {proposalId};", cancellationToken);
        }
        catch (Exception error) when (Internal.EfSqlExceptionTranslator.HasErrorNumber(error, 51393))
        {
            throw new Application.Common.Exceptions.ConflictException(
                "POI vừa được thêm vào một tuyến nên chỉ ngừng sử dụng được.", DeletePoiProposalCommandHandler.InRouteCode);
        }
    }

    // The same projection as the route's scheduled-tours list (EfRouteRevisionRepository.ListScheduledToursAsync).
    public async Task<IReadOnlyList<RouteScheduledTourView>> ListScheduledToursUsingAsync(Guid proposalId,
        CancellationToken cancellationToken) =>
        await dbContext.Tours.AsNoTracking()
            .Where(tour => (tour.State == "SCHEDULED" || tour.State == "READY") && tour.RouteRevisionId != null &&
                dbContext.RouteRevisionStops.Any(stop => stop.RouteRevisionId == tour.RouteRevisionId &&
                    stop.PoiProposalRevision.ProposalId == proposalId))
            .OrderBy(tour => tour.ScheduledStartAt).ThenBy(tour => tour.Id)
            .Select(tour => new RouteScheduledTourView(tour.Id, tour.Name, tour.ScheduledStartAt, tour.State,
                tour.IsShortNotice ? tour.ScheduledStartAt : tour.ScheduledStartAt.AddHours(-TourSchedule.RegistrationCloseHours),
                tour.IsShortNotice))
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiProposalRevision>> ListCurrentRevisionsAsync(
        IReadOnlyCollection<Guid> proposalIds, CancellationToken cancellationToken) =>
        await dbContext.PoiProposalRevisions.AsNoTracking()
            .Include(revision => revision.MapVersion).ThenInclude(map => map.AreaKeyNavigation)
            .Include(revision => revision.PoiProposalSubmission)
            .Where(revision => proposalIds.Contains(revision.ProposalId) &&
                revision.RevisionNumber == revision.Proposal.CurrentRevision)
            .ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiNarrationRevision>> ListNarrationsAsync(Guid proposalId, CancellationToken cancellationToken) =>
        await NarrationsWithUsers().Where(narration => narration.ProposalId == proposalId)
            .OrderByDescending(narration => narration.RevisionNumber).ToArrayAsync(cancellationToken);

    public async Task<IReadOnlyList<PoiNarrationRevision>> ListCurrentNarrationsAsync(
        IReadOnlyCollection<Guid> proposalIds, CancellationToken cancellationToken) =>
        await NarrationsWithUsers()
            .Where(narration => proposalIds.Contains(narration.ProposalId) &&
                (narration.State == PoiNarrationStates.Draft || narration.State == PoiNarrationStates.Approved))
            .ToArrayAsync(cancellationToken);

    public Task<PoiNarrationRevision?> FindNarrationAsync(Guid proposalId, int revisionNumber, CancellationToken cancellationToken) =>
        dbContext.PoiNarrationRevisions.SingleOrDefaultAsync(
            narration => narration.ProposalId == proposalId && narration.RevisionNumber == revisionNumber, cancellationToken);

    public Task<PoiNarrationRevision?> FindNarrationInStateAsync(Guid proposalId, string state, CancellationToken cancellationToken) =>
        dbContext.PoiNarrationRevisions.SingleOrDefaultAsync(
            narration => narration.ProposalId == proposalId && narration.State == state, cancellationToken);

    public async Task<int> GetLastNarrationNumberAsync(Guid proposalId, CancellationToken cancellationToken) =>
        await dbContext.PoiNarrationRevisions.Where(narration => narration.ProposalId == proposalId)
            .Select(narration => (int?)narration.RevisionNumber).MaxAsync(cancellationToken) ?? 0;

    public Task<PoiNarrationRevision?> GetNarrationForViewAsync(Guid narrationId, CancellationToken cancellationToken) =>
        NarrationsWithUsers().SingleOrDefaultAsync(narration => narration.Id == narrationId, cancellationToken);

    public Task<PoiNarrationRequestReceipt?> FindNarrationReceiptAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
        dbContext.PoiNarrationRequestReceipts.AsNoTracking()
            .SingleOrDefaultAsync(receipt => receipt.ActorUserId == actorUserId && receipt.RequestId == requestId, cancellationToken);

    public void Add(PoiNarrationRevision narration) => dbContext.PoiNarrationRevisions.Add(narration);
    public void Add(PoiNarrationRequestReceipt receipt) => dbContext.PoiNarrationRequestReceipts.Add(receipt);
    public void Add(PoiProposal proposal) => dbContext.PoiProposals.Add(proposal);
    public void Add(PoiProposalRevision revision) => dbContext.PoiProposalRevisions.Add(revision);
    public void Add(PoiProposalSubmission submission) => dbContext.PoiProposalSubmissions.Add(submission);
    public void AddAuditLog(AuditLog auditLog) => dbContext.AuditLogs.Add(auditLog);

    private IQueryable<PoiNarrationRevision> NarrationsWithUsers() =>
        dbContext.PoiNarrationRevisions.AsNoTracking()
            .Include(narration => narration.CreatedByUser)
            .Include(narration => narration.LastEditedByUser)
            .Include(narration => narration.ApprovedByUser);
}
