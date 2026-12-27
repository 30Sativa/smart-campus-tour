using FluentValidation;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.ApprovePoiNarration;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiNarration;
using SmartCampus.Application.Features.MapPoi.Commands.SavePoiNarrationDraft;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiProposal;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0079 on a real database: a POI made with the form is saved with its first narration draft in one transaction,
/// and the only narration of a POI with none approved cannot be discarded. POIs imported from robot pose files keep
/// coming in without a narration.
/// </summary>
public sealed partial class PoiImportSqlTests
{
    private static PoiProposalDraft Library(Guid mapId) => new(mapId, "Thư viện", "Giới thiệu", null, 2.5m, 2.5m, 0m, "FRONT");

    [SchemaV11Fact]
    public async Task CreateWithNarration_SavesThePoiAndDraftOne_InOneTransaction_AndARetryAddsNoSecondDraft()
    {
        await using var h = await Harness.Create();
        var requestId = Guid.NewGuid();
        var request = new CreatePoiProposalRequest(requestId, Library(h.MapId), new("  Đây là thư viện.  "));

        var created = await h.Send(new CreatePoiProposalCommand(h.StaffId, request));

        // The response already carries draft 1, so the web need not read the POI again.
        Assert.NotNull(created.Narration);
        Assert.Null(created.Narration!.Approved);
        Assert.Equal(1, created.Narration.Draft!.RevisionNumber);
        Assert.Equal(h.StaffId, created.Narration.Draft.LastEditedByUserId);
        // A retry returns that POI and its draft 1, not a second POI or draft. (Timestamps are compared by the rows
        // below: the first view is built from the tracked entities, the replay from SQL.)
        var replay = await h.Send(new CreatePoiProposalCommand(h.StaffId, request));
        Assert.Equal(created.Id, replay.Id);
        Assert.Equal(created.RowVersion, replay.RowVersion);
        Assert.Equal(created.Revision.Id, replay.Revision.Id);
        Assert.Equal(1, replay.Narration!.Draft!.RevisionNumber);
        Assert.Equal(created.Narration.Draft.RowVersion, replay.Narration.Draft.RowVersion);

        await using var db = h.Context();
        var proposal = await db.PoiProposals.AsNoTracking().SingleAsync();
        var narration = await db.PoiNarrationRevisions.AsNoTracking().SingleAsync();
        Assert.Equal(proposal.Id, narration.ProposalId);
        Assert.Equal(1, narration.RevisionNumber);
        Assert.Equal(PoiNarrationStates.Draft, narration.State);
        Assert.Equal("Đây là thư viện.", narration.NarrationText);
        Assert.Equal(h.StaffId, narration.CreatedByUserId);
        Assert.Equal(h.StaffId, narration.LastEditedByUserId);
        Assert.Equal(["POI_NARRATION_DRAFT_CREATED", "POI_PROPOSAL_CREATED"], await db.AuditLogs
            .Where(audit => audit.Action == "POI_PROPOSAL_CREATED" || audit.Action.StartsWith("POI_NARRATION"))
            .OrderBy(audit => audit.Action).Select(audit => audit.Action).ToArrayAsync());

        // The same request id with another narration is another request.
        var other = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new CreatePoiProposalCommand(h.StaffId,
            request with { Narration = new("Nội dung khác.") })));
        Assert.Equal("IDEMPOTENCY_CONFLICT", other.Code);
    }

    [SchemaV11Theory]
    [InlineData(null)]
    [InlineData("   ")]
    public async Task CreateWithoutNarration_IsRefused_AndWritesNothing(string? text)
    {
        await using var h = await Harness.Create();
        var narration = text is null ? null : new PoiNarrationDraft(text);

        var refused = await Assert.ThrowsAsync<ValidationException>(() => h.Send(new CreatePoiProposalCommand(h.StaffId,
            new(Guid.NewGuid(), Library(h.MapId), narration))));

        var failure = Assert.Single(refused.Errors);
        Assert.Equal(MapPoiErrorCodes.NarrationRequired, failure.ErrorCode);
        Assert.Equal("Cần viết thuyết minh để tạo POI.", failure.ErrorMessage);
        await using var db = h.Context();
        Assert.False(await db.PoiProposals.AnyAsync());
        Assert.False(await db.PoiNarrationRevisions.AnyAsync());
    }

    [SchemaV11Fact]
    public async Task TheCreatorCannotApproveDraftOne_AnotherStaffCan()
    {
        await using var h = await Harness.Create();
        var created = await h.Send(new CreatePoiProposalCommand(h.StaffId, new(Guid.NewGuid(), Library(h.MapId), new("Đây là thư viện."))));
        var draft = created.Narration!.Draft!;

        var self = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new ApprovePoiNarrationCommand(h.StaffId, created.Id, 1,
            new(Guid.NewGuid(), draft.RowVersion))));
        Assert.Equal("NARRATION_SELF_APPROVAL_FORBIDDEN", self.Code);

        var approved = await h.Send(new ApprovePoiNarrationCommand(h.ReviewerId, created.Id, 1, new(Guid.NewGuid(), draft.RowVersion)));
        Assert.Equal(PoiNarrationStates.Approved, approved.State);
        Assert.Equal(h.ReviewerId, approved.ApprovedByUserId);
    }

    [SchemaV11Fact]
    public async Task TheOnlyDraftOfAPoiWithNoApprovedNarration_CannotBeDiscarded_ADraftBesideAnApprovedOneCan()
    {
        await using var h = await Harness.Create();
        var created = await h.Send(new CreatePoiProposalCommand(h.StaffId, new(Guid.NewGuid(), Library(h.MapId), new("Đây là thư viện."))));
        var first = created.Narration!.Draft!;

        var last = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new DiscardPoiNarrationCommand(h.StaffId, created.Id, 1,
            new(Guid.NewGuid(), first.RowVersion))));
        Assert.Equal("NARRATION_LAST_VERSION", last.Code);
        Assert.Equal("POI cần có thuyết minh. Sửa bản nháp này thay vì bỏ.", last.Message);
        await using (var db = h.Context())
        {
            Assert.Equal(PoiNarrationStates.Draft, (await db.PoiNarrationRevisions.AsNoTracking().SingleAsync()).State);
            Assert.False(await db.AuditLogs.AnyAsync(audit => audit.Action == "POI_NARRATION_DISCARDED"));
        }

        // Once a version is approved, a new draft is one change that can be dropped; the approved one stays in use.
        await h.Send(new ApprovePoiNarrationCommand(h.ReviewerId, created.Id, 1, new(Guid.NewGuid(), first.RowVersion)));
        var second = await h.Send(new SavePoiNarrationDraftCommand(h.StaffId, created.Id, new(Guid.NewGuid(), null, "Bản sửa.", null)));
        var discarded = await h.Send(new DiscardPoiNarrationCommand(h.StaffId, created.Id, 2, new(Guid.NewGuid(), second.RowVersion)));
        Assert.Equal(PoiNarrationStates.Discarded, discarded.State);
        var view = await h.Send(new GetPoiProposalQuery(created.Id));
        Assert.Equal(1, view.Narration!.Approved!.RevisionNumber);
        Assert.Null(view.Narration.Draft);
    }

    [SchemaV11Fact]
    public async Task ImportedPoi_StillComesInWithoutNarration()
    {
        await using var h = await Harness.Create();

        var proposalId = Assert.Single((await h.Import([File("poi_a.yaml", "POI_A")])).CreatedProposalIds);

        var view = await h.Send(new GetPoiProposalQuery(proposalId));
        Assert.Null(view.Narration!.Approved);
        Assert.Null(view.Narration.Draft);
        await using var db = h.Context();
        Assert.False(await db.PoiNarrationRevisions.AnyAsync());
    }
}
