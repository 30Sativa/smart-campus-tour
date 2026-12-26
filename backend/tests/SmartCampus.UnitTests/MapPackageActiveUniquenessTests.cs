using System.IO.Compression;
using System.Text;
using SmartCampus.Application.Common.Abstractions.Persistence;
using SmartCampus.Application.Common.Exceptions;
using SmartCampus.Application.Features.MapPoi.Commands.CreateMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.ReopenMapVersion;
using SmartCampus.Application.Features.MapPoi.Commands.RetireMapVersion;
using SmartCampus.Application.Features.MapPoi.MapPackage;
using SmartCampus.Application.Features.MapPoi.Models;
using SmartCampus.Application.Features.MapPoi.Queries.ListMapAreas;
using SmartCampus.Domain.Entities;

namespace SmartCampus.UnitTests;

public sealed class MapPackageActiveUniquenessTests
{
    private static readonly Guid ActorId = Guid.Parse("11111111-1111-1111-1111-111111111111");

    [Fact]
    public async Task Upload_duplicate_package_to_new_or_existing_other_area_while_active_returns_409_conflict()
    {
        var harness = new Harness();
        var package = CreateMapPackage("shared");

        var areaA = await harness.UploadAsync("area-a", "Tòa A", package);

        var toNewArea = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.UploadAsync("area-b", "Tòa B", package));
        Assert.Equal("MAP_PACKAGE_DUPLICATE", toNewArea.Code);
        Assert.Contains("Tòa A", toNewArea.Message);
        Assert.Contains("v1", toNewArea.Message);
        Assert.DoesNotContain(harness.Repository.Areas, area => area.AreaKey == "area-b");

        // Pre-seed area-c with another version, then try uploading the active area-a package into area-c.
        await harness.UploadAsync("area-c", "Tòa C", CreateMapPackage("other"));
        var toExistingArea = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.UploadAsync("area-c", "Tòa C", package));
        Assert.Equal("MAP_PACKAGE_DUPLICATE", toExistingArea.Code);
        Assert.Contains("Tòa A", toExistingArea.Message);
        Assert.Contains($"v{areaA.VersionNumber}", toExistingArea.Message);
    }

    [Fact]
    public async Task Upload_same_package_to_different_area_succeeds_after_retiring_original_version()
    {
        var harness = new Harness();
        var package = CreateMapPackage("shared");

        var areaA = await harness.UploadAsync("area-a", "Tòa A", package);
        await harness.RetireAsync(areaA.Id, areaA.RowVersion, "Ngừng dùng để chuyển sang Tòa B");

        var areaB = await harness.UploadAsync("area-b", "Tòa B", package);

        Assert.Equal("area-b", areaB.AreaKey);
        Assert.Equal(1, areaB.VersionNumber);
        Assert.Equal(areaA.PackageSha256, areaB.PackageSha256);
    }

    [Fact]
    public async Task Reopen_retired_version_while_same_package_is_active_elsewhere_returns_409_conflict()
    {
        var harness = new Harness();
        var package = CreateMapPackage("shared");

        var areaA = await harness.UploadAsync("area-a", "Tòa A", package);
        var retiredA = await harness.RetireAsync(areaA.Id, areaA.RowVersion, "Tạm ngừng ở Tòa A");
        var areaB = await harness.UploadAsync("area-b", "Tòa B", package);

        var conflict = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.ReopenAsync(areaA.Id, retiredA.RowVersion));

        Assert.Equal("MAP_PACKAGE_DUPLICATE", conflict.Code);
        Assert.Contains("Tòa B", conflict.Message);
        Assert.Contains($"v{areaB.VersionNumber}", conflict.Message);
        var storedA = await harness.Repository.FindMapVersionAsync(areaA.Id, includePackage: false, CancellationToken.None);
        Assert.NotNull(storedA?.RetiredAt);
    }

    [Fact]
    public async Task Reopen_retired_version_succeeds_after_other_areas_active_version_is_retired()
    {
        var harness = new Harness();
        var package = CreateMapPackage("shared");

        var areaA = await harness.UploadAsync("area-a", "Tòa A", package);
        var retiredA = await harness.RetireAsync(areaA.Id, areaA.RowVersion, "Ngừng ở Tòa A");
        var areaB = await harness.UploadAsync("area-b", "Tòa B", package);
        await harness.RetireAsync(areaB.Id, areaB.RowVersion, "Ngừng ở Tòa B");

        var reopenedA = await harness.ReopenAsync(areaA.Id, retiredA.RowVersion);

        Assert.Equal("ACTIVE", reopenedA.Status);
        Assert.Null(reopenedA.RetiredAt);
    }

    [Fact]
    public async Task New_area_may_take_the_name_of_an_area_retired_as_a_whole_but_not_of_one_still_in_use()
    {
        var harness = new Harness();
        var areaA = await harness.UploadAsync("toa-a", "Tòa A", CreateMapPackage("a1"));
        await harness.UploadAsync("toa-b", "Tòa B", CreateMapPackage("b1"));

        var heldByActive = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.UploadAsync("toa-a-2", " tòa a ", CreateMapPackage("a2")));
        Assert.Equal(CreateMapVersionCommandHandler.AreaNameTakenCode, heldByActive.Code);

        await harness.RetireAsync(areaA.Id, areaA.RowVersion, "Ngừng Tòa A");
        var reused = await harness.UploadAsync("toa-a-2", " tòa a ", CreateMapPackage("a2"));
        Assert.Equal("toa-a-2", reused.AreaKey);
        Assert.Equal(2, harness.Repository.Areas.Count(area => area.DisplayName.Trim().ToUpperInvariant() == "TÒA A"));

        // Tòa B is still in use, so its name stays taken.
        var stillHeld = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.UploadAsync("toa-b-2", "Tòa B", CreateMapPackage("b2")));
        Assert.Equal(CreateMapVersionCommandHandler.AreaNameTakenCode, stillHeld.Code);
    }

    [Fact]
    public async Task Same_area_checks_and_idempotency_retry_keep_precedence_over_cross_area_check()
    {
        var harness = new Harness();
        var sharedPackage = CreateMapPackage("shared");
        var retryRequestId = Guid.NewGuid();

        var areaA = await harness.UploadAsync("area-a", "Tòa A", sharedPackage, retryRequestId);
        // Same requestId replay returns the original version even before any duplicate checks.
        var replayed = await harness.UploadAsync("area-a", "Tòa A", sharedPackage, retryRequestId);
        Assert.Equal(areaA.Id, replayed.Id);

        // Retiring areaA makes the package available elsewhere, e.g. areaB.
        await harness.RetireAsync(areaA.Id, areaA.RowVersion, "Ngừng ở Tòa A");
        await harness.UploadAsync("area-b", "Tòa B", sharedPackage);

        // Re-uploading the same package into areaA still hits the same-area duplicate message first.
        var sameAreaDuplicate = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.UploadAsync("area-a", "Tòa A", sharedPackage));
        Assert.Equal("MAP_PACKAGE_DUPLICATE", sameAreaDuplicate.Code);
        Assert.Equal("Gói này đã được tải lên ở Tòa A · v1.", sameAreaDuplicate.Message);

        // New area with taken display name hits MAP_AREA_NAME_TAKEN before cross-area package check.
        var takenName = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.UploadAsync("area-c", "tòa b", sharedPackage));
        Assert.Equal(CreateMapVersionCommandHandler.AreaNameTakenCode, takenName.Code);

        // Existing area with mismatched display name hits MAP_AREA_NAME_CONFLICT before cross-area package check.
        var nameConflict = await Assert.ThrowsAsync<ConflictException>(() =>
            harness.UploadAsync("area-a", "Tên Khác", sharedPackage));
        Assert.Equal("MAP_AREA_NAME_CONFLICT", nameConflict.Code);
    }

    [Fact]
    public async Task Upload_to_an_existing_area_is_an_edit_of_its_newest_version_and_a_new_area_has_no_source()
    {
        var harness = new Harness();

        var v1 = await harness.UploadAsync("lib", "Thư viện", CreateMapPackage("lib-1"));
        Assert.Equal((MapVersionSources.Upload, null, null), (v1.Source, v1.SourceMapVersionId, v1.SourceVersionNumber));

        var v2 = await harness.UploadAsync("lib", "Thư viện", CreateMapPackage("lib-2"));
        var v3 = await harness.UploadAsync("lib", "Thư viện", CreateMapPackage("lib-3"));
        Assert.Equal((3, MapVersionSources.Edited, v2.Id, 2), (v3.VersionNumber, v3.Source, v3.SourceMapVersionId, v3.SourceVersionNumber));
        Assert.Equal(v2.Id, harness.Repository.Versions.Single(v => v.Id == v3.Id).SourceMapVersionId);

        // The newest by VersionNumber counts even when it is retired: the new version follows it.
        await harness.RetireAsync(v3.Id, v3.RowVersion, "Bản quét lỗi");
        var v4 = await harness.UploadAsync("lib", "Thư viện", CreateMapPackage("lib-4"));
        Assert.Equal((v3.Id, 3), (v4.SourceMapVersionId, v4.SourceVersionNumber));

        // A retry with the same requestId answers the stored version, not a second edit.
        var requestId = Guid.NewGuid();
        var v5 = await harness.UploadAsync("lib", "Thư viện", CreateMapPackage("lib-5"), requestId);
        Assert.Equal(v5.Id, (await harness.UploadAsync("lib", "Thư viện", CreateMapPackage("lib-5"), requestId)).Id);
        Assert.Equal(5, harness.Repository.Versions.Count(v => v.AreaKey == "lib"));
    }

    private static byte[] CreateMapPackage(string marker)
    {
        var pgm = $"P2\n# {marker}\n4 4\n255\n254 254 254 254\n254 254 254 254\n254 254 254 254\n254 254 254 254\n";
        const string yaml = "image: map.pgm\nmode: trinary\nresolution: 1\norigin: [0, 0, 0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.196\n";
        using var stream = new MemoryStream();
        using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: true))
        {
            foreach (var (name, text) in new[] { ("map.yaml", yaml), ("map.pgm", pgm) })
            {
                var entry = archive.CreateEntry(name);
                entry.LastWriteTime = new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero);
                using var output = entry.Open();
                output.Write(Encoding.ASCII.GetBytes(text));
            }
        }
        return stream.ToArray();
    }

    private sealed class Harness
    {
        private readonly MutableTimeProvider _clock = new();
        public InMemoryMapVersionRepository Repository { get; } = new();
        private readonly CreateMapVersionCommandHandler _createHandler;
        private readonly RetireMapVersionCommandHandler _retireHandler;
        private readonly ReopenMapVersionCommandHandler _reopenHandler;

        public Harness()
        {
            var requestLock = new NoOpRequestLock();
            _createHandler = new CreateMapVersionCommandHandler(Repository, requestLock, _clock);
            _retireHandler = new RetireMapVersionCommandHandler(Repository, _clock);
            _reopenHandler = new ReopenMapVersionCommandHandler(Repository, _clock);
        }

        public async Task<MapVersionView> UploadAsync(string areaKey, string areaName, byte[] packageBytes, Guid? requestId = null)
        {
            _clock.AdvanceSeconds(1);
            var fromVersion = (await Repository.FindLatestMapVersionAsync(areaKey, CancellationToken.None))?.VersionNumber ?? 1;
            var stamped = MapPackageStamp.ExtractAndStrip(packageBytes).AreaKey is null
                ? MapPackageStamp.Stamp(packageBytes, areaKey, fromVersion)
                : packageBytes;
            return await _createHandler.Handle(
                new CreateMapVersionCommand(ActorId, new(areaKey, areaName, requestId ?? Guid.NewGuid(), stamped)),
                CancellationToken.None);
        }

        public Task<MapVersionView> RetireAsync(Guid mapVersionId, string expectedRowVersion, string reason)
        {
            _clock.AdvanceSeconds(1);
            return _retireHandler.Handle(
                new RetireMapVersionCommand(ActorId, mapVersionId, new(reason, expectedRowVersion)),
                CancellationToken.None);
        }

        public Task<MapVersionView> ReopenAsync(Guid mapVersionId, string? expectedRowVersion)
        {
            _clock.AdvanceSeconds(1);
            return _reopenHandler.Handle(
                new ReopenMapVersionCommand(ActorId, mapVersionId, new(expectedRowVersion)),
                CancellationToken.None);
        }
    }

    private sealed class MutableTimeProvider : TimeProvider
    {
        private DateTimeOffset _now = new(2026, 12, 4, 8, 0, 0, TimeSpan.Zero);
        public void AdvanceSeconds(int seconds) => _now = _now.AddSeconds(seconds);
        public override DateTimeOffset GetUtcNow() => _now;
    }

    private sealed class NoOpRequestLock : IMapPoiRequestLock
    {
        public Task LockRequestAsync(Guid actorUserId, Guid requestId, string operation, CancellationToken cancellationToken) =>
            Task.CompletedTask;
    }

    private sealed class InMemoryMapVersionRepository : IMapVersionRepository
    {
        public List<MapArea> Areas { get; } = [];
        public List<MapVersion> Versions { get; } = [];
        public List<AuditLog> AuditLogs { get; } = [];

        public Task<IReadOnlyList<MapArea>> ListAreasHoldingNamesAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<MapArea>>(Areas
                .Where(area => Versions.All(v => v.AreaKey != area.AreaKey) || Versions.Any(v => v.AreaKey == area.AreaKey && v.RetiredAt is null))
                .ToArray());
        public Task<IReadOnlyList<MapAreaOption>> ListMapAreaOptionsAsync(CancellationToken cancellationToken) =>
            Task.FromResult<IReadOnlyList<MapAreaOption>>(Areas
                .Select(area => new MapAreaOption(area.AreaKey, area.DisplayName,
                    Versions.Count(v => v.AreaKey == area.AreaKey && v.RetiredAt is null)))
                .ToArray());
        public Task<RobotMapLoad?> ReadRobotMapLoadAsync(Guid robotId, CancellationToken cancellationToken) =>
            Task.FromResult<RobotMapLoad?>(null);
        public Task<RobotCommand?> FindOpenLoadMapAsync(Guid robotId, CancellationToken cancellationToken) =>
            Task.FromResult<RobotCommand?>(null);

        public Task<MapArea?> LockAreaAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult(Areas.SingleOrDefault(area => area.AreaKey == areaKey));

        public Task LockNewAreaNamesAsync(CancellationToken cancellationToken) => Task.CompletedTask;

        public Task<MapArea?> GetAreaAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult(Areas.SingleOrDefault(area => area.AreaKey == areaKey));

        public Task<MapVersion?> FindMapUploadRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.SingleOrDefault(v => v.UploadedByUserId == actorUserId && v.UploadRequestId == requestId));

        public Task<MapVersion?> FindLatestMapVersionAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.Where(v => v.AreaKey == areaKey).MaxBy(v => v.VersionNumber));

        public Task<MapVersion?> FindMapVersionByNumberAsync(string areaKey, int versionNumber, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.SingleOrDefault(v => v.AreaKey == areaKey && v.VersionNumber == versionNumber));

        public Task<int> GetNextMapVersionAsync(string areaKey, CancellationToken cancellationToken) =>
            Task.FromResult((Versions.Where(v => v.AreaKey == areaKey).Select(v => (int?)v.VersionNumber).Max() ?? 0) + 1);

        public Task<int?> FindVersionNumberByPackageAsync(string areaKey, byte[] packageSha256, CancellationToken cancellationToken) =>
            Task.FromResult(Versions
                .Where(v => v.AreaKey == areaKey && v.PackageSha256.SequenceEqual(packageSha256))
                .Select(v => (int?)v.VersionNumber)
                .SingleOrDefault());

        public Task<ActiveMapPackageMatch?> FindActiveVersionByPackageAsync(
            byte[] packageSha256, Guid? excludeMapVersionId, CancellationToken cancellationToken) =>
            Task.FromResult(Versions
                .Where(v => v.RetiredAt is null &&
                            v.PackageSha256.SequenceEqual(packageSha256) &&
                            (excludeMapVersionId is null || v.Id != excludeMapVersionId.Value))
                .OrderBy(v => v.UploadedAt)
                .ThenBy(v => v.Id)
                .Select(v => new ActiveMapPackageMatch(v.Id, v.AreaKey, v.AreaKeyNavigation.DisplayName, v.VersionNumber))
                .FirstOrDefault());

        public Task<MapVersion?> FindMapVersionAsync(Guid id, bool includePackage, CancellationToken cancellationToken) =>
            Task.FromResult(Versions.SingleOrDefault(v => v.Id == id));

        public Task LockMapPreparationStateAsync(Guid mapVersionId, CancellationToken cancellationToken) => Task.CompletedTask;

        public Task<(bool Found, DateTimeOffset? RetiredAt)> LockMapVersionRowAsync(Guid mapVersionId, CancellationToken cancellationToken)
        {
            var version = Versions.SingleOrDefault(v => v.Id == mapVersionId);
            return Task.FromResult(version is null ? (false, (DateTimeOffset?)null) : (true, version.RetiredAt));
        }

        public Task SetMapVersionRetirementAsync(Guid mapVersionId, DateTimeOffset? retiredAt, Guid? retiredByUserId, string? reason,
            CancellationToken cancellationToken)
        {
            var version = Versions.Single(v => v.Id == mapVersionId);
            version.RetiredAt = retiredAt;
            version.RetiredByUserId = retiredByUserId;
            version.RetirementReason = reason;
            return Task.CompletedTask;
        }

        public Task<MapRetirementImpact> GetMapRetirementImpactAsync(Guid mapVersionId, CancellationToken cancellationToken) =>
            Task.FromResult(new MapRetirementImpact(mapVersionId, [], [], [], [], []));

        public void Add(MapArea area) => Areas.Add(area);

        public void Add(MapVersion mapVersion)
        {
            mapVersion.AreaKeyNavigation = Areas.Single(area => area.AreaKey == mapVersion.AreaKey);
            Versions.Add(mapVersion);
        }

        public void AddAuditLog(AuditLog auditLog) => AuditLogs.Add(auditLog);

        public Task<IReadOnlyList<MapVersion>> ListMapVersionsAsync(string? areaKey, int take, bool includeRetired, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListLatestDeploymentChecksForPhysicalRobotsAsync(CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<Robot>> ListAssignedPhysicalRobotsAsync(CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<Robot?> ReadRobotForReadinessAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<MapDeploymentCheck?> FindDeploymentRequestAsync(Guid actorUserId, Guid requestId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<Robot?> FindPhysicalRobotAsync(string robotCode, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task LockRobotDeploymentStateAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<bool> LockAndReadConnectionConfirmationAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckForRobotAsync(Guid robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<MapDeploymentCheck?> GetLatestDeploymentCheckAsync(Guid mapVersionId, Guid? robotId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksForMapAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<bool> IsMapVersionRetiredAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public Task<IReadOnlyList<MapDeploymentCheck>> ListDeploymentChecksAsync(Guid mapVersionId, CancellationToken cancellationToken) => throw new NotImplementedException();
        public void Add(MapDeploymentCheck deploymentCheck) => throw new NotImplementedException();
    }
}
