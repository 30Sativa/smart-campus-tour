using FluentValidation;
using Microsoft.EntityFrameworkCore;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.CreatePoiRevision;
using SmartCampus.Application.Features.MapPoi.Commands.DiscardPoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.ReactivatePoiProposal;
using SmartCampus.Application.Features.MapPoi.Commands.RetirePoiProposal;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.PoiImport.Models;
using SmartCampus.Application.Features.MapPoi.Queries.GetPoiProposal;

namespace SmartCampus.IntegrationTests;

/// <summary>
/// ADR-0084: a new POI position keeps Routes:MinStopSeparationMeters (1 m by default) from the current revision of every
/// other POI on the same map that is neither discarded nor retired; create, move, reactivate and import are checked.
/// </summary>
public sealed partial class PoiImportSqlTests
{
    private static string TooCloseMessage(string name, string meters) =>
        $"Điểm quá gần POI \"{name}\" (cách {meters} m). Các POI trên cùng bản đồ phải cách nhau ít nhất 1,00 m.";

    [SchemaV11Fact]
    public async Task Create_InsideAnotherPoisCircle_Is422NamingTheNearest_AndExactlyTheDistanceIsAllowed()
    {
        await using var h = await Harness.Create();
        await StaffPoi(h, "Thư viện", 1.5m, 1.5m);
        await StaffPoi(h, "Phòng lab", 1.5m, 3.5m);

        var error = await Assert.ThrowsAsync<ValidationException>(() => StaffPoi(h, "Sảnh", 1.5m, 2.1m));

        AssertTooClose(error, TooCloseMessage("Thư viện", "0,60"));
        await h.AssertCounts(2, 2, 0);
        // The limit itself is far enough, as for two route stops.
        await StaffPoi(h, "Hội trường", 2.5m, 1.5m);
        await h.AssertCounts(3, 3, 0);
    }

    [SchemaV11Fact]
    public async Task Revision_MovingInsideACircleIsRefused_KeepingAnOlderClosePositionIsNot()
    {
        await using var h = await Harness.Create();
        await StaffPoi(h, "Thư viện", 1.5m, 1.5m);
        var lab = await StaffPoi(h, "Phòng lab", 2.5m, 2.5m);

        var moved = await Assert.ThrowsAsync<ValidationException>(() => h.Send(new CreatePoiRevisionCommand(h.StaffId, lab.Id,
            new(Guid.NewGuid(), lab.CurrentRevision, lab.RowVersion, Draft(h, lab.Revision, x: 1.5m, y: 2.0m)))));
        AssertTooClose(moved, TooCloseMessage("Thư viện", "0,50"));

        // A pair saved before the rule: an edit that keeps the map and X/Y writes no new position and goes through.
        await using (var db = h.Context())
            await db.Database.ExecuteSqlInterpolatedAsync($"UPDATE dbo.PoiProposalRevisions SET X = 1.5, Y = 2.0 WHERE ProposalId = {lab.Id}");
        var legacy = await h.Send(new GetPoiProposalQuery(lab.Id));
        var renamed = await h.Send(new CreatePoiRevisionCommand(h.StaffId, lab.Id,
            new(Guid.NewGuid(), legacy.CurrentRevision, legacy.RowVersion, Draft(h, legacy.Revision, name: "Phòng lab mới"))));
        Assert.Equal("Phòng lab mới", renamed.Revision.Name);
        // Moving it again must leave the circle.
        var stillClose = await Assert.ThrowsAsync<ValidationException>(() => h.Send(new CreatePoiRevisionCommand(h.StaffId, lab.Id,
            new(Guid.NewGuid(), renamed.CurrentRevision, renamed.RowVersion, Draft(h, renamed.Revision, x: 1.5m, y: 2.1m)))));
        AssertTooClose(stillClose, TooCloseMessage("Thư viện", "0,60"));
    }

    [SchemaV11Fact]
    public async Task DiscardedAndRetiredPois_FreeTheirSpot_AndReactivationIsRefusedWhileANewPoiStandsThere()
    {
        await using var h = await Harness.Create();
        var draft = await StaffPoi(h, "Bản nháp", 2.5m, 2.5m);
        await h.Send(new DiscardPoiProposalCommand(h.StaffId, draft.Id, new(draft.CurrentRevision, draft.RowVersion)));
        await StaffPoi(h, "Thay bản nháp", 2.5m, 2.5m);

        // A POI that passed and is in a route is retired, not discarded (ADR-0062).
        var hall = await Passed(h, "POI_HALL", "Hội trường", 1.5m, 1.5m);
        await h.SaveRoute(hall.Revision.Id);
        var current = await h.Send(new GetPoiProposalQuery(hall.Id));
        var retired = await h.Send(new RetirePoiProposalCommand(h.StaffId, hall.Id, new(Guid.NewGuid(), current.RowVersion)));
        var replacement = await StaffPoi(h, "Hội trường mới", 1.5m, 1.8m);

        var refused = await Assert.ThrowsAsync<ValidationException>(() => h.Send(
            new ReactivatePoiProposalCommand(h.StaffId, hall.Id, new(Guid.NewGuid(), retired.RowVersion))));
        AssertTooClose(refused, TooCloseMessage("Hội trường mới", "0,30"));
        Assert.NotNull((await h.Send(new GetPoiProposalQuery(hall.Id))).RetiredAt);

        await h.Send(new DiscardPoiProposalCommand(h.StaffId, replacement.Id, new(replacement.CurrentRevision, replacement.RowVersion)));
        var active = await h.Send(new ReactivatePoiProposalCommand(h.StaffId, hall.Id, new(Guid.NewGuid(), retired.RowVersion)));
        Assert.Null(active.RetiredAt);
    }

    [SchemaV11Fact]
    public async Task Import_ComparesEachFileWithThePoisOnTheMap_AndWithTheFilesBeforeIt()
    {
        await using var h = await Harness.Create();
        await StaffPoi(h, "Thư viện", 1.5m, 1.5m);

        var preview = await h.Preview(
            File("near-existing.yaml", "POI_NEAR", x: 1.5m, y: 2.0m),
            File("first.yaml", "POI_FIRST", x: 2.5m, y: 3.5m),
            File("near-first.yaml", "POI_SECOND", x: 3.0m, y: 3.5m),
            File("far.yaml", "POI_FAR", x: 3.5m, y: 1.5m));

        Assert.Equal([MapPoiErrorCodes.PoiTooCloseToExisting, null, MapPoiErrorCodes.PoiTooCloseToExisting, null],
            preview.Files.Select(file => file.ErrorCode));
        Assert.Equal([PoiImportActions.Create, PoiImportActions.Create], preview.Files.Where(file => file.ErrorCode is null).Select(file => file.Action));
        Assert.Equal(TooCloseMessage("Thư viện", "0,50"), preview.Files[0].ErrorMessage);
        Assert.Equal(TooCloseMessage("POI nhập", "0,50"), preview.Files[2].ErrorMessage);
        Assert.False(preview.CanImport);
        await Assert.ThrowsAsync<SmartCampus.Application.Common.Exceptions.ConflictException>(() => h.Import(
            [File("near-existing.yaml", "POI_NEAR", x: 1.5m, y: 2.0m), File("far.yaml", "POI_FAR", x: 3.5m, y: 1.5m)]));
        await h.AssertCounts(1, 1, 0);

        // A new capture of an imported POI at the same X/Y is not a new position.
        var far = (await h.Import([File("far.yaml", "POI_FAR", x: 3.5m, y: 1.5m)])).CreatedProposalIds.Single();
        var again = Assert.Single((await h.Preview(File("far-again.yaml", "POI_FAR", name: "POI nhập lại", x: 3.5m, y: 1.5m))).Files);
        Assert.Equal((PoiImportActions.NewRevision, (string?)null), (again.Action, again.ErrorCode));
        Assert.NotEqual(Guid.Empty, far);
    }

    private static Task<PoiProposalView> StaffPoi(Harness h, string name, decimal x, decimal y) =>
        h.Send(new CreatePoiProposalCommand(h.StaffId, new(Guid.NewGuid(),
            new(h.MapId, name, "Giới thiệu", null, x, y, 0m, "FRONT"), PoiTestNarration.Draft)));

    private static PoiProposalDraft Draft(Harness h, PoiRevisionView revision, string? name = null, decimal? x = null, decimal? y = null) =>
        new(h.MapId, name ?? revision.Name, revision.Purpose, revision.Description, x ?? revision.X, y ?? revision.Y, revision.Yaw, revision.CameraPreset);

    private static void AssertTooClose(ValidationException error, string message)
    {
        var failure = Assert.Single(error.Errors);
        Assert.Equal(MapPoiErrorCodes.PoiTooCloseToExisting, failure.ErrorCode);
        Assert.Equal(message, failure.ErrorMessage);
    }
}
