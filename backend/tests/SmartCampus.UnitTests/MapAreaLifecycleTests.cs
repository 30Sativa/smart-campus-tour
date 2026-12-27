using System.Reflection;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.DeleteMapArea;
using SmartCampus.Application.Features.MapPoi.Commands.RestoreMapArea;
using SmartCampus.Application.Features.MapPoi.Commands.RetireMapArea;
using SmartCampus.Application.Features.MapPoi.Common;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

/// <summary>ADR-0097: every 409 of "Ngừng sử dụng khu vực" and "Xóa khu vực", and what each writes when it passes.</summary>
public sealed class MapAreaLifecycleTests
{
    private static readonly Guid ActorId = Guid.Parse("11111111-1111-1111-1111-111111111111");
    private static readonly Guid V1 = Guid.Parse("00000000-0000-0000-0000-0000000000a1");
    private static readonly Guid V2 = Guid.Parse("00000000-0000-0000-0000-0000000000a2");
    private static readonly Guid V3 = Guid.Parse("00000000-0000-0000-0000-0000000000a3");
    private static readonly DateTimeOffset Earlier = new(2026, 12, 1, 8, 0, 0, TimeSpan.Zero);

    // ---- Ngừng sử dụng khu vực ----

    [Fact]
    public async Task Retire_is_refused_with_AREA_IN_USE_while_a_robot_holds_a_version_of_the_area()
    {
        var h = new Harness { Blockers = new(["amr_01", "amr_02"], [], []) };

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Retire());

        Assert.Equal(MapAreaLifecycleCodes.InUse, error.Code);
        Assert.Contains("amr_01, amr_02", error.Message);
        Assert.Contains("không thể ngừng sử dụng hoặc xóa khu vực", error.Message);
        Assert.DoesNotContain("Tour", error.Message);
        Assert.Equal([("ROBOT", "amr_01"), ("ROBOT", "amr_02")], error.Blockers!.Select(b => (b.Code, b.Message)));
        h.AssertNothingWritten();
    }

    [Theory]
    [InlineData("Tour sáng thứ Hai")]   // SCHEDULED
    [InlineData("Tour đã sẵn sàng")]   // READY
    [InlineData("Tour đang chạy")]     // RUNNING
    public async Task Retire_is_refused_with_AREA_IN_USE_while_a_scheduled_ready_or_running_Tour_uses_a_version(string tourName)
    {
        var h = new Harness { Blockers = new([], [tourName], []) };

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Retire());

        Assert.Equal(MapAreaLifecycleCodes.InUse, error.Code);
        Assert.Contains(tourName, error.Message);
        Assert.DoesNotContain("Bỏ gán robot", error.Message);
        Assert.Equal(("TOUR", tourName), (Assert.Single(error.Blockers!).Code, error.Blockers![0].Message));
        h.AssertNothingWritten();
    }

    [Fact]
    public async Task Retire_lists_robots_and_Tours_together_when_both_block()
    {
        var h = new Harness { Blockers = new(["amr_01"], ["Tour A"], []) };

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Retire());

        Assert.Equal(["ROBOT", "TOUR"], error.Blockers!.Select(b => b.Code));
        h.AssertNothingWritten();
    }

    [Fact]
    public async Task Retire_is_refused_with_AREA_IN_USE_while_a_robot_is_still_scanning_the_area()
    {
        // A RUNNING or SAVING scan would upload its package as a new in-use version after the area was retired.
        var h = new Harness { Blockers = new([], [], ["amr_03"]) };

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Retire());

        Assert.Equal(MapAreaLifecycleCodes.InUse, error.Code);
        Assert.Contains("amr_03 đang quét khu vực này", error.Message);
        Assert.Contains("Kết thúc hoặc hủy phiên quét", error.Message);
        Assert.Equal([("MAPPING_SESSION", "Robot amr_03 đang quét khu vực này")], error.Blockers!.Select(b => (b.Code, b.Message)));
        h.AssertNothingWritten();
    }

    [Fact]
    public async Task Retire_names_every_kind_of_blocker_when_robots_Tours_and_a_scan_all_block()
    {
        var h = new Harness { Blockers = new(["amr_01"], ["Tour A"], ["amr_03"]) };

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Retire());

        Assert.Equal(["ROBOT", "TOUR", "MAPPING_SESSION"], error.Blockers!.Select(b => b.Code));
        Assert.Contains("amr_01", error.Message);
        Assert.Contains("Tour A", error.Message);
        Assert.Contains("amr_03 đang quét", error.Message);
        Assert.Contains("hủy phiên quét trước", error.Message);
        h.AssertNothingWritten();
    }

    [Fact]
    public async Task Retire_locks_every_version_in_use_before_reading_blockers_then_retires_each_and_audits_the_area()
    {
        var h = new Harness();
        h.Versions[V1] = new(V1, 1, Earlier);   // already retired: left as it is
        h.Versions[V2] = new(V2, 2, null);
        h.Versions[V3] = new(V3, 3, null);

        var result = await h.Retire("  Khu đã dời  ");

        Assert.Equal(("pilot", "Tầng 6", 2), (result.AreaKey, result.DisplayName, result.RetiredVersionCount));
        Assert.Equal(["area:pilot", $"prep:{V2}", $"prep:{V3}", "blockers"], h.Calls.Take(4));
        Assert.Equal(Earlier, h.Versions[V1].RetiredAt);
        Assert.All(new[] { V2, V3 }, id => Assert.Equal("Khu đã dời", h.Reasons[id]));
        Assert.Equal(2, h.Audits.Count(a => a.Action == MapRetirementCodes.RetiredAudit));
        var area = Assert.Single(h.Audits, a => a.Action == MapAreaLifecycleCodes.RetiredAudit);
        Assert.Equal(("MapArea", "pilot"), (area.EntityType, area.EntityId));
        Assert.Equal(V3, h.ActiveVersionIdAtRetire);
        Assert.Contains($"\"activeVersionIdAtRetire\":\"{V3:D}\"", area.DataJson);
    }

    [Fact]
    public async Task Retire_without_a_reason_stamps_the_default_and_an_area_with_nothing_in_use_writes_nothing()
    {
        var h = new Harness();
        h.Versions[V1] = new(V1, 1, null);

        await h.Retire(null);
        Assert.Equal(MapAreaLifecycleCodes.DefaultRetireReason, h.Reasons[V1]);
        Assert.Equal(V1, h.ActiveVersionIdAtRetire);

        var again = await h.Retire(null);
        Assert.Equal(0, again.RetiredVersionCount);
        Assert.Single(h.Audits, a => a.Action == MapAreaLifecycleCodes.RetiredAudit);
        Assert.Equal(V1, h.ActiveVersionIdAtRetire);
    }

    [Fact]
    public async Task Retire_and_delete_of_an_unknown_area_return_404()
    {
        var h = new Harness { AreaExists = false };
        await Assert.ThrowsAsync<NotFoundException>(() => h.Retire());
        await Assert.ThrowsAsync<NotFoundException>(() => h.Delete());
        await Assert.ThrowsAsync<NotFoundException>(() => h.Restore());
    }

    // ---- Khôi phục ----

    [Fact]
    public async Task Restore_reopens_only_the_newest_retired_version()
    {
        var h = new Harness();
        h.Versions[V1] = new(V1, 1, Earlier);
        h.Versions[V2] = new(V2, 2, Earlier);
        h.Versions[V3] = new(V3, 3, null);

        var result = await h.Restore();

        Assert.Equal(V2, result.RestoredVersion?.Id);
        Assert.Equal([V2], result.RestoredVersions.Select(v => v.Id));
        Assert.Empty(result.SkippedVersions);
        Assert.Equal("đã mở: v2", result.Summary);
        Assert.Null(h.Versions[V2].RetiredAt);
        Assert.Equal(Earlier, h.Versions[V1].RetiredAt);
        Assert.Null(h.ActiveVersionIdAtRetire);
        Assert.Single(h.Audits, a => a.Action == MapRetirementCodes.ReopenedAudit);
        Assert.Single(h.Audits, a => a.Action == MapAreaLifecycleCodes.RestoredAudit);
    }

    [Fact]
    public async Task Restore_of_an_area_retired_as_a_whole_is_refused_while_another_area_in_use_has_taken_its_name()
    {
        var h = new Harness();
        h.Versions[V1] = new(V1, 1, Earlier);
        h.NameHolders.Add(new MapArea { AreaKey = "pilot", DisplayName = "Tầng 6" });      // itself: ignored
        h.NameHolders.Add(new MapArea { AreaKey = "tang-6-2", DisplayName = "tầng 6" });

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Restore());

        Assert.Equal(CreateMapVersionCommandHandler.AreaNameTakenCode, error.Code);
        Assert.Equal("Khu vực tầng 6 (tang-6-2) đang dùng tên này. Ngừng sử dụng khu vực đó rồi mới khôi phục Tầng 6 (pilot).", error.Message);
        Assert.Contains("names", h.Calls);
        h.AssertNothingWritten();
    }

    [Fact]
    public async Task Restore_of_an_area_retired_as_a_whole_goes_ahead_when_no_area_in_use_has_its_name()
    {
        var h = new Harness();
        h.Versions[V1] = new(V1, 1, Earlier);
        h.NameHolders.Add(new MapArea { AreaKey = "tang-7", DisplayName = "Tầng 7" });

        var result = await h.Restore();

        Assert.Equal(V1, result.RestoredVersion?.Id);
        Assert.Null(h.Versions[V1].RetiredAt);
    }

    [Fact]
    public async Task Restore_prefers_ActiveVersionIdAtRetire_over_a_newer_retired_version()
    {
        var h = new Harness { ActiveVersionIdAtRetire = V1 };
        h.Versions[V1] = new(V1, 1, Earlier);
        h.Versions[V2] = new(V2, 2, Earlier);

        var result = await h.Restore();

        Assert.Equal(V1, result.RestoredVersion?.Id);
        Assert.Equal("đã mở: v1", result.Summary);
        Assert.Null(h.Versions[V1].RetiredAt);
        Assert.Equal(Earlier, h.Versions[V2].RetiredAt);
        Assert.Null(h.ActiveVersionIdAtRetire);
    }

    [Fact]
    public async Task Restore_skips_duplicate_v2_and_reopens_clean_v1_with_summary()
    {
        var h = new Harness();
        h.Versions[V1] = new(V1, 1, null);
        h.Versions[V2] = new(V2, 2, null);
        h.PackageConflicts[V2] = new(Guid.NewGuid(), "betea", "Betea", 1);

        var retire = await h.Retire();
        Assert.Equal(2, retire.RetiredVersionCount);
        Assert.Equal(V2, h.ActiveVersionIdAtRetire);

        var result = await h.Restore();

        Assert.Equal(V1, result.RestoredVersion?.Id);
        Assert.Equal([V1], result.RestoredVersions.Select(v => v.Id));
        var skipped = Assert.Single(result.SkippedVersions);
        Assert.Equal((V2, 2, "trùng gói Betea · v1", "Betea", 1),
            (skipped.MapVersionId, skipped.VersionNumber, skipped.Reason, skipped.ConflictAreaName, skipped.ConflictVersionNumber));
        Assert.Equal("đã mở: v1; bỏ qua: v2 (trùng gói Betea · v1)", result.Summary);
        Assert.Null(h.Versions[V1].RetiredAt);
        Assert.NotNull(h.Versions[V2].RetiredAt);
        Assert.Null(h.ActiveVersionIdAtRetire);
    }

    [Fact]
    public async Task Restore_when_all_retired_versions_collide_returns_skipped_summary_without_throwing()
    {
        var h = new Harness { ActiveVersionIdAtRetire = V2 };
        h.Versions[V2] = new(V2, 2, Earlier);
        h.PackageConflicts[V2] = new(Guid.NewGuid(), "betea", "Betea", 1);

        var result = await h.Restore();

        Assert.Null(result.RestoredVersion);
        Assert.Empty(result.RestoredVersions);
        Assert.Single(result.SkippedVersions);
        Assert.Equal("đã mở: không có; bỏ qua: v2 (trùng gói Betea · v1)", result.Summary);
        Assert.Equal(Earlier, h.Versions[V2].RetiredAt);
        Assert.Equal(V2, h.ActiveVersionIdAtRetire);
        var audit = Assert.Single(h.Audits, a => a.Action == MapAreaLifecycleCodes.RestoredAudit);
        Assert.Equal("SKIPPED", audit.ResultCode);
    }

    [Fact]
    public async Task Restore_of_an_area_without_a_retired_version_changes_nothing()
    {
        var h = new Harness();
        h.Versions[V1] = new(V1, 1, null);

        var result = await h.Restore();

        Assert.Null(result.RestoredVersion);
        Assert.Empty(result.RestoredVersions);
        Assert.Empty(result.SkippedVersions);
        h.AssertNothingWritten();
    }

    // ---- Xóa khu vực ----

    [Theory]
    [InlineData("MAP_ASSIGNMENT")]
    [InlineData("DEPLOYMENT_CHECK")]
    [InlineData("POI")]
    [InlineData("ROUTE")]
    [InlineData("TOUR")]
    [InlineData("MAPPING_SESSION")]
    [InlineData("OTHER_AREA")]
    public async Task Delete_is_refused_with_AREA_HAS_DATA_for_each_kind_of_reference(string code)
    {
        var counts = code switch
        {
            "MAP_ASSIGNMENT" => MapAreaReferenceCounts.None with { MapAssignments = 1 },
            "DEPLOYMENT_CHECK" => MapAreaReferenceCounts.None with { DeploymentChecks = 2 },
            "POI" => MapAreaReferenceCounts.None with { Pois = 3 },
            "ROUTE" => MapAreaReferenceCounts.None with { Routes = 1 },
            "TOUR" => MapAreaReferenceCounts.None with { Tours = 1 },
            "MAPPING_SESSION" => MapAreaReferenceCounts.None with { RunningMappingSessions = 1 },
            _ => MapAreaReferenceCounts.None with { OtherAreaReferences = 1 },
        };
        var h = new Harness { Counts = counts };
        h.Versions[V1] = new(V1, 1, null);

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Delete());

        Assert.Equal(MapAreaLifecycleCodes.HasData, error.Code);
        Assert.Equal(code, Assert.Single(error.Blockers!).Code);
        Assert.Contains(error.Blockers![0].Message, error.Message);
        Assert.False(h.Deleted);
        h.AssertNothingWritten();
    }

    [Fact]
    public async Task Delete_lists_every_kind_of_reference_with_its_count()
    {
        var h = new Harness { Counts = new(1, 2, 3, 4, 5, 6, 7) };

        var error = await Assert.ThrowsAsync<ConflictException>(() => h.Delete());

        Assert.Equal(["MAP_ASSIGNMENT", "DEPLOYMENT_CHECK", "POI", "ROUTE", "TOUR", "MAPPING_SESSION", "OTHER_AREA"],
            error.Blockers!.Select(b => b.Code));
        Assert.EndsWith(": 3", error.Blockers!.Single(b => b.Code == "POI").Message);
    }

    [Fact]
    public async Task Delete_counts_under_the_area_and_every_version_lock_then_deletes_and_audits_name_and_version_count()
    {
        var h = new Harness { Deletion = new(2, 1, 2) };
        h.Versions[V2] = new(V2, 2, Earlier);
        h.Versions[V1] = new(V1, 1, null);

        var result = await h.Delete();

        Assert.Equal(("pilot", "Tầng 6", 2, 1), (result.AreaKey, result.DisplayName, result.DeletedVersionCount, result.DeletedMappingSessionCount));
        Assert.Equal(["area:pilot", $"prep:{V1}", $"prep:{V2}", "count", "delete"], h.Calls);
        var audit = Assert.Single(h.Audits);
        Assert.Equal((MapAreaLifecycleCodes.DeletedAudit, "MapArea", "pilot", ActorId), (audit.Action, audit.EntityType, audit.EntityId, audit.ActorUserId));
        Assert.Contains("\"deletedVersionCount\":2", audit.DataJson);
        Assert.Contains("\"displayName\":", audit.DataJson);
    }

    private sealed class Harness
    {
        public bool AreaExists { get; init; } = true;
        public Guid? ActiveVersionIdAtRetire { get; set; }
        public Dictionary<Guid, ActiveMapPackageMatch> PackageConflicts { get; } = [];
        public MapAreaRetireBlockers Blockers { get; init; } = new([], [], []);
        public MapAreaReferenceCounts Counts { get; init; } = MapAreaReferenceCounts.None;
        public MapAreaDeletion Deletion { get; init; } = new(0, 0, 0);
        public Dictionary<Guid, MapAreaVersionState> Versions { get; } = [];
        public Dictionary<Guid, string?> Reasons { get; } = [];
        public List<string> Calls { get; } = [];
        public List<AuditLog> Audits { get; } = [];
        /// <summary>What ListAreasHoldingNamesAsync returns: other areas in use (ADR-0066 item 6).</summary>
        public List<MapArea> NameHolders { get; } = [];
        public bool Deleted { get; private set; }
        private readonly TimeProvider _clock = TimeProvider.System;

        public Task<MapAreaRetirementResult> Retire(string? reason = null) =>
            new RetireMapAreaCommandHandler(new Areas(this), Maps(), _clock)
                .Handle(new RetireMapAreaCommand(ActorId, "pilot", new(reason)), CancellationToken.None);

        public Task<MapAreaRestoreResult> Restore() =>
            new RestoreMapAreaCommandHandler(new Areas(this), Maps(), _clock)
                .Handle(new RestoreMapAreaCommand(ActorId, "pilot"), CancellationToken.None);

        public Task<MapAreaDeleteResult> Delete() =>
            new DeleteMapAreaCommandHandler(new Areas(this), Maps(), _clock)
                .Handle(new DeleteMapAreaCommand(ActorId, "pilot"), CancellationToken.None);

        public void AssertNothingWritten()
        {
            Assert.Empty(Audits);
            Assert.Empty(Reasons);
            Assert.All(Versions.Values, version => Assert.DoesNotContain($"set:{version.Id}", Calls));
        }

        private IMapVersionRepository Maps()
        {
            var proxy = DispatchProxy.Create<IMapVersionRepository, MethodProxy>();
            ((MethodProxy)(object)proxy).Handler = (method, args) => method.Name switch
            {
                nameof(IMapVersionRepository.LockMapPreparationStateAsync) => Record($"prep:{args[0]}", Task.CompletedTask),
                nameof(IMapVersionRepository.LockMapVersionRowAsync) =>
                    Task.FromResult(Versions.TryGetValue((Guid)args[0]!, out var state) ? (true, state.RetiredAt) : (false, (DateTimeOffset?)null)),
                nameof(IMapVersionRepository.SetMapVersionRetirementAsync) => SetRetirement((Guid)args[0]!, (DateTimeOffset?)args[1], (string?)args[3]),
                nameof(IMapVersionRepository.FindMapVersionAsync) => Task.FromResult<MapVersion?>(Map((Guid)args[0]!)),
                nameof(IMapVersionRepository.FindActiveVersionByPackageAsync) => Task.FromResult<ActiveMapPackageMatch?>(
                    PackageConflicts.TryGetValue((Guid)args[1]!, out var conflict) ? conflict : null),
                nameof(IMapVersionRepository.AddAuditLog) => AddAudit((AuditLog)args[0]!),
                nameof(IMapVersionRepository.LockNewAreaNamesAsync) => Record("names", Task.CompletedTask),
                nameof(IMapVersionRepository.ListAreasHoldingNamesAsync) => Task.FromResult<IReadOnlyList<MapArea>>(NameHolders.ToArray()),
                _ => throw new NotImplementedException(method.Name)
            };
            return proxy;
        }

        private object? Record(string call, object? result) { Calls.Add(call); return result; }

        private Task SetRetirement(Guid id, DateTimeOffset? retiredAt, string? reason)
        {
            Calls.Add($"set:{id}");
            Versions[id] = Versions[id] with { RetiredAt = retiredAt };
            if (retiredAt is not null) Reasons[id] = reason;
            return Task.CompletedTask;
        }

        private object? AddAudit(AuditLog audit) { Audits.Add(audit); return null; }

        private MapVersion? Map(Guid id) => !Versions.TryGetValue(id, out var state) ? null : new MapVersion
        {
            Id = id, AreaKey = "pilot", VersionNumber = state.VersionNumber, MapKey = "pilot", PackageFileName = "pilot.zip",
            PackageSha256 = new byte[32], RequestHash = new byte[32], PackageBytes = [], ImageFileName = "map.pgm", FrameId = "map",
            ValidationStatus = "VALID", Source = MapVersionSources.Upload, RetiredAt = state.RetiredAt,
            RetiredByUserId = state.RetiredAt is null ? null : ActorId, RetirementReason = state.RetiredAt is null ? null : "Cũ",
            AreaKeyNavigation = new MapArea { AreaKey = "pilot", DisplayName = "Tầng 6" }
        };

        private sealed class Areas(Harness h) : IMapAreaLifecycleRepository
        {
            public Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken)
            {
                h.Calls.Add($"area:{areaKey}");
                return Task.FromResult(h.AreaExists
                    ? new MapArea { AreaKey = areaKey, DisplayName = "Tầng 6", ActiveVersionIdAtRetire = h.ActiveVersionIdAtRetire }
                    : null);
            }

            public Task<IReadOnlyList<MapAreaVersionState>> ListAreaVersionsAsync(string areaKey, CancellationToken cancellationToken) =>
                Task.FromResult<IReadOnlyList<MapAreaVersionState>>(h.Versions.Values.ToArray());

            public Task<MapAreaRetireBlockers> GetRetireBlockersAsync(string areaKey, CancellationToken cancellationToken)
            {
                h.Calls.Add("blockers");
                return Task.FromResult(h.Blockers);
            }

            public Task<IReadOnlyDictionary<string, MapAreaReferenceCounts>> CountReferencesAsync(
                IReadOnlyCollection<string> areaKeys, CancellationToken cancellationToken)
            {
                h.Calls.Add("count");
                return Task.FromResult<IReadOnlyDictionary<string, MapAreaReferenceCounts>>(
                    areaKeys.ToDictionary(key => key, _ => h.Counts));
            }

            public Task<MapAreaDeletion> DeleteAreaAsync(string areaKey, CancellationToken cancellationToken)
            {
                h.Calls.Add("delete");
                h.Deleted = true;
                return Task.FromResult(h.Deletion);
            }

            public Task SetActiveVersionIdAtRetireAsync(string areaKey, Guid? activeVersionId, CancellationToken cancellationToken)
            {
                h.ActiveVersionIdAtRetire = activeVersionId;
                return Task.CompletedTask;
            }

            public void AddAuditLog(AuditLog auditLog) => h.Audits.Add(auditLog);
        }
    }

    private class MethodProxy : DispatchProxy
    {
        public Func<MethodInfo, object?[], object?> Handler { get; set; } = (_, _) => null;
        protected override object? Invoke(MethodInfo? targetMethod, object?[]? args) => Handler(targetMethod!, args ?? []);
    }
}
