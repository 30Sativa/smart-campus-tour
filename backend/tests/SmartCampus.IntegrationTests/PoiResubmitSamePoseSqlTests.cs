using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiRevision;
using SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.RecordPoiVerification;
using SmartCampus.Application.Features.MapPoi.Commands.ResubmitPoiSamePose;
using SmartCampus.Application.Features.MapPoi.Commands.SubmitPoiProposal;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiHistory;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiProposal;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiProposals;
using SmartCampus.Application.Features.MapPoi.Queries.ListPoiVerificationQueue;
using SmartCampus.Application.Features.Routes.Models;
using SmartCampus.Application.Features.Routes.Queries.GetRouteRevision;
using SmartCampus.Application.Features.Routes.Queries.ListVersionedRoutes;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// Staff after a POI FAIL (spec 30/11/2026 A1, A2, D1): a submitted revision waiting for its own result reads
/// <c>awaitingResult</c> although <c>navigationStatus</c> still shows the FAIL its fingerprint carries; "gửi kiểm lại cùng
/// vị trí" copies the failed revision and submits the copy in one transaction; the route list says whether a robot is ready.
/// </summary>
public sealed partial class PoiImportSqlTests
{
    private const string FailReason = "Robot lệch định vị khi tới điểm.";

    [SchemaV11Fact]
    public async Task ContentOnlyRevisionSubmittedAfterAFail_IsAwaitingItsResult_UntilTechnicalRecordsOne()
    {
        await using var h = await Harness.Create();
        var failed = await Failed(h, "Thư viện");
        Assert.False(failed.Revision.AwaitingResult);
        Assert.Null(failed.Revision.PreviousResult);

        // A rename keeps the pose, so the FAIL still stands for the fingerprint of the new revision.
        var renamed = await h.Send(new CreatePoiRevisionCommand(h.StaffId, failed.Id, new(Guid.NewGuid(), failed.CurrentRevision, failed.RowVersion,
            new(h.MapId, "Thư viện mới", failed.Revision.Purpose, null, failed.Revision.X, failed.Revision.Y, failed.Revision.Yaw, failed.Revision.CameraPreset))));
        Assert.False(renamed.Revision.AwaitingResult);
        var submitted = await h.Send(new SubmitPoiProposalCommand(h.StaffId, failed.Id, new(Guid.NewGuid(), renamed.CurrentRevision, renamed.RowVersion)));

        Assert.Equal("FAIL", submitted.Revision.NavigationStatus);
        Assert.True(submitted.Revision.AwaitingResult);
        Assert.Equal(FailReason, submitted.Revision.PreviousResult?.Reason);
        await AssertEveryReaderAgrees(h, failed.Id, awaiting: true, "FAIL");

        // A further edit while it waits is refused with its own code.
        var edit = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new CreatePoiRevisionCommand(h.StaffId, failed.Id,
            new(Guid.NewGuid(), submitted.CurrentRevision, submitted.RowVersion,
                new(h.MapId, "Thư viện khác", submitted.Revision.Purpose, null, submitted.Revision.X, submitted.Revision.Y, submitted.Revision.Yaw, submitted.Revision.CameraPreset)))));
        Assert.Equal("POI_AWAITING_RESULT", edit.Code);

        await h.Send(new RecordPoiVerificationCommand(h.TechnicalId, failed.Id, submitted.CurrentRevision, new(Guid.NewGuid(), submitted.CurrentRevision,
            submitted.RowVersion, Robot, "PASS", true, true, true, true, null, "Kiểm tra lại tại chỗ.")));

        var passed = await h.Send(new GetPoiProposalQuery(failed.Id));
        Assert.Equal("PASS", passed.Revision.NavigationStatus);
        Assert.False(passed.Revision.AwaitingResult);
        Assert.Null(passed.Revision.PreviousResult);
        await AssertEveryReaderAgrees(h, failed.Id, awaiting: false, "PASS");
    }

    [SchemaV11Fact]
    public async Task ResubmitSamePose_AfterAFail_AddsOneIdenticalSubmittedRevision_AndARetryAddsNothing()
    {
        await using var h = await Harness.Create();
        var failed = await Failed(h, "Hội trường");
        var failedAt = (await h.Send(new GetPoiHistoryQuery(failed.Id))).VerificationRecords.Single().CheckedAt;
        var requestId = Guid.NewGuid();

        var resubmitted = await h.Send(new ResubmitPoiSamePoseCommand(h.StaffId, failed.Id, new(requestId, failed.CurrentRevision, failed.RowVersion)));

        Assert.Equal(failed.CurrentRevision + 1, resubmitted.CurrentRevision);
        var (before, after) = (failed.Revision, resubmitted.Revision);
        Assert.Equal((before.MapVersionId, before.Name, before.Purpose, before.Description, before.X, before.Y, before.Yaw, before.CameraPreset, before.NavigationFingerprint),
            (after.MapVersionId, after.Name, after.Purpose, after.Description, after.X, after.Y, after.Yaw, after.CameraPreset, after.NavigationFingerprint));
        Assert.True(after.IsSubmitted);
        Assert.Equal("FAIL", after.NavigationStatus);
        Assert.True(after.AwaitingResult);
        Assert.Equal((failedAt, FailReason), (after.PreviousResult!.RecordedAt, after.PreviousResult.Reason));
        Assert.Contains((await h.Send(new ListPoiVerificationQueueQuery(h.MapId))), item => item.ProposalId == failed.Id);
        await AssertEveryReaderAgrees(h, failed.Id, awaiting: true, "FAIL");
        await AssertWrites(h, failed.Id, revisions: 2, submissions: 2, resubmitAudits: 1);

        // The same request id again: the committed result, nothing new.
        var retry = await h.Send(new ResubmitPoiSamePoseCommand(h.StaffId, failed.Id, new(requestId, failed.CurrentRevision, failed.RowVersion)));
        Assert.Equal(resubmitted.CurrentRevision, retry.CurrentRevision);
        Assert.Equal(resubmitted.Revision.Id, retry.Revision.Id);
        await AssertWrites(h, failed.Id, revisions: 2, submissions: 2, resubmitAudits: 1);

        // Still waiting: a second resubmission is refused.
        var waiting = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new ResubmitPoiSamePoseCommand(h.StaffId, failed.Id,
            new(Guid.NewGuid(), resubmitted.CurrentRevision, resubmitted.RowVersion))));
        Assert.Equal("POI_AWAITING_RESULT", waiting.Code);

        // Technical checks the copy: PASS, and there is nothing left to resubmit.
        await h.Send(new RecordPoiVerificationCommand(h.TechnicalId, failed.Id, resubmitted.CurrentRevision, new(Guid.NewGuid(), resubmitted.CurrentRevision,
            resubmitted.RowVersion, Robot, "PASS", true, true, true, true, null, "Robot đã sửa, kiểm lại.")));
        var passed = await h.Send(new GetPoiProposalQuery(failed.Id));
        Assert.Equal("PASS", passed.Revision.NavigationStatus);
        Assert.False(passed.Revision.AwaitingResult);
        var already = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new ResubmitPoiSamePoseCommand(h.StaffId, failed.Id,
            new(Guid.NewGuid(), passed.CurrentRevision, passed.RowVersion))));
        Assert.Equal("POI_ALREADY_PASSED", already.Code);
        await AssertWrites(h, failed.Id, revisions: 2, submissions: 2, resubmitAudits: 1);
    }

    [SchemaV11Fact]
    public async Task ResubmitSamePose_WithoutAResultYet_OrOnADiscardedPoi_IsRefusedWithoutWrites()
    {
        await using var h = await Harness.Create();
        var created = await h.Send(new CreatePoiProposalCommand(h.StaffId, new(Guid.NewGuid(),
            new(h.MapId, "Phòng lab", "Giới thiệu", null, 2.5m, 2.5m, 0m, "FRONT"), PoiTestNarration.Draft)));
        var draft = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new ResubmitPoiSamePoseCommand(h.StaffId, created.Id,
            new(Guid.NewGuid(), created.CurrentRevision, created.RowVersion))));
        Assert.Equal("POI_NOT_SUBMITTED", draft.Code);
        var submitted = await h.Send(new SubmitPoiProposalCommand(h.StaffId, created.Id, new(Guid.NewGuid(), 1, created.RowVersion)));

        var waiting = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new ResubmitPoiSamePoseCommand(h.StaffId, created.Id,
            new(Guid.NewGuid(), submitted.CurrentRevision, submitted.RowVersion))));
        Assert.Equal("POI_AWAITING_RESULT", waiting.Code);
        await AssertWrites(h, created.Id, revisions: 1, submissions: 1, resubmitAudits: 0);

        var failed = await Failed(h, "Sảnh");
        var discarded = await h.Send(new DiscardPoiProposalCommand(h.StaffId, failed.Id, new(failed.CurrentRevision, failed.RowVersion)));
        var gone = await Assert.ThrowsAsync<ConflictException>(() => h.Send(new ResubmitPoiSamePoseCommand(h.StaffId, failed.Id,
            new(Guid.NewGuid(), discarded.CurrentRevision, discarded.RowVersion))));
        Assert.Equal("POI_PROPOSAL_DISCARDED", gone.Code);
        await AssertWrites(h, failed.Id, revisions: 1, submissions: 1, resubmitAudits: 0);
    }

    [SchemaV11Fact]
    public async Task RouteList_SaysWhetherAReadyRobotCanRunTheRoute()
    {
        await using var h = await Harness.Create();
        var route = await h.SaveRoute(await h.ContentPoi("POI_ROUTE"));

        Assert.True((await ListedRoute(h, route.RouteId)).HasReadyRobot);
        // Other readers of a revision do not compute it.
        Assert.Null((await h.Send(new GetRouteRevisionQuery(route.RouteId, route.RevisionId, false))).HasReadyRobot);

        // The robot's newest deployment check fails: no active robot is ready on the map (amr_backup holds no map).
        await h.RecordDeployment(passed: false);
        Assert.False((await ListedRoute(h, route.RouteId)).HasReadyRobot);
    }

    private static async Task<RouteRevisionView> ListedRoute(Harness h, Guid routeId) =>
        (await h.Send(new ListVersionedRoutesQuery(null, null, 1, 100))).Items.Single(item => item.RouteId == routeId);

    /// <summary>A Staff POI submitted and recorded FAIL on its first revision.</summary>
    private static async Task<PoiProposalView> Failed(Harness h, string name)
    {
        var x = name.Length % 2 == 0 ? 1.5m : 2.5m;
        var created = await h.Send(new CreatePoiProposalCommand(h.StaffId, new(Guid.NewGuid(),
            new(h.MapId, name, "Giới thiệu", null, x, 3.5m, 0m, "FRONT"), PoiTestNarration.Draft)));
        var submitted = await h.Send(new SubmitPoiProposalCommand(h.StaffId, created.Id, new(Guid.NewGuid(), 1, created.RowVersion)));
        await h.Send(new RecordPoiVerificationCommand(h.TechnicalId, created.Id, 1, new(Guid.NewGuid(), 1, submitted.RowVersion, Robot,
            "FAIL", true, true, false, true, FailReason, "Kiểm tra tại chỗ.")));
        var failed = await h.Send(new GetPoiProposalQuery(created.Id));
        Assert.Equal("FAIL", failed.Revision.NavigationStatus);
        return failed;
    }

    /// <summary>The detail view, the Staff list and the history's current revision read the same state.</summary>
    private static async Task AssertEveryReaderAgrees(Harness h, Guid proposalId, bool awaiting, string status)
    {
        var detail = await h.Send(new GetPoiProposalQuery(proposalId));
        var listed = (await h.Send(new ListPoiProposalsQuery(h.MapId))).Single(item => item.Id == proposalId);
        var history = (await h.Send(new GetPoiHistoryQuery(proposalId))).Revisions.Single(revision => revision.RevisionNumber == detail.CurrentRevision);
        foreach (var revision in new[] { detail.Revision, listed.Revision, history })
        {
            Assert.Equal(awaiting, revision.AwaitingResult);
            Assert.Equal(status, revision.NavigationStatus);
            Assert.Equal(detail.Revision.PreviousResult, revision.PreviousResult);
        }
        // Older revisions in the history are never waiting.
        Assert.All((await h.Send(new GetPoiHistoryQuery(proposalId))).Revisions.Where(revision => revision.RevisionNumber != detail.CurrentRevision),
            revision => Assert.False(revision.AwaitingResult));
    }

    private static async Task AssertWrites(Harness h, Guid proposalId, int revisions, int submissions, int resubmitAudits)
    {
        await using var db = h.Context();
        Assert.Equal(revisions, await db.PoiProposalRevisions.CountAsync(revision => revision.ProposalId == proposalId));
        Assert.Equal(submissions, await db.PoiProposalSubmissions.CountAsync(submission => submission.ProposalRevision.ProposalId == proposalId));
        Assert.Equal(resubmitAudits, await db.AuditLogs.CountAsync(audit =>
            audit.Action == "POI_PROPOSAL_RESUBMITTED_SAME_POSE" && audit.EntityId == proposalId.ToString()));
    }
}
